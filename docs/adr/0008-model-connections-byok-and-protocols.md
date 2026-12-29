# ADR 0008：BYOK 模型连接、三种接口协议与密钥隔离

- 状态：已接受（MS6-00 本地实现）
- 日期：2026-12-29
- 背景来源：ROADMAP M7.6 `MS6-00`、维护者要求支持 OpenAI Responses API、Anthropic Messages API 与 OpenAI Chat Completions 兼容接口

## 背景与问题

MS6-00 之前，系统只能在服务端 `.env` 中配置 `AGENT_MODELS` 与 `OPENAI_API_KEY` / `ANTHROPIC_API_KEY`：

1. 普通用户无法在界面配置自己的模型密钥，`AGENT_MODELS` 为空时 Bot 模型下拉为空且创建按钮禁用；M7.6 模板与主 Bot 规划依赖「指引去配置」真实可用。
2. `modelResolver` 硬编码读取 `process.env`，协议类型仅 `openai`/`anthropic` 且不支持 `baseUrl`，无法接入 OpenAI Chat 兼容服务（DeepSeek、OpenRouter、Ollama 等）。
3. 若允许用户自带 Key（BYOK），必须防止密钥泄露、跨用户盗刷（IDOR）、自定义 `baseUrl` 引发 SSRF，以及泄露到浏览器包或 run 快照中。

## 决策

### 1. 显式三协议枚举 `apiProtocol`

模型连接持久化 `apiProtocol`：

- `openai-responses` → `createOpenAI({ apiKey, baseURL, fetch }).responses(model)`，请求 `{baseUrl}/responses`（Bearer）
- `openai-chat` → `createOpenAI({ apiKey, baseURL, fetch }).chat(model)`，请求 `{baseUrl}/chat/completions`（Bearer）
- `anthropic-messages` → `createAnthropic({ apiKey, baseURL, fetch }).messages(model)`，默认请求 `{baseUrl}/messages`（`baseURL` 默认 `https://api.anthropic.com/v1` 时为 `/v1/messages`，`x-api-key` + `anthropic-version`）

映射基于已锁定并实测的版本（`ai@7.1.21`、`@ai-sdk/openai@4.0.145`、`@ai-sdk/anthropic@4.0.129`），返回值均为 AI SDK 模型对象，直接供 `executeAgent` 的 `streamText` 使用。标准兼容端点直接复用 `openai.chat`，不为三协议新增 `@ai-sdk/openai-compatible` 依赖；未来若遇到非标准第三方 Chat 端点需特殊兼容，再按流程固定版本评估引入。

供应商类型 `provider`（`openai` / `anthropic` / `openai-compatible`）仅用于展示、组合校验与鉴权方式区分；Worker 不直接信任快照或客户端传入的协议/provider 组合——服务端 `canonicalizeModelForOwner` 在 Bot 保存时从连接行写回权威的 `provider`、`apiProtocol`，Worker 执行时再从数据库读取连接行校验。

### 2. 密钥加密与最小暴露

- 新表 `flockai.model_connections`（迁移 `0011_m7_6_model_connections`）存储 `key_ciphertext`、`key_iv`、`key_auth_tag`、`key_last4`。
- 使用标准库 `node:crypto` 的 **AES-256-GCM**（每次随机 12 字节 IV + authTag，`scrypt` 派生 32 字节密钥），主密钥读取自环境变量 `MODEL_CREDENTIALS_SECRET`（至少 16 字符）。未配置或过短时拒绝写入并返回 `MODEL_CREDENTIALS_SECRET_MISSING`，无硬编码默认密钥。主密钥更换需要重新录入或迁移密文（已写入 `.env.example`）。
- 所有 API DTO 经 `modelConnectionDtoSchema` 解析，仅含 `hasKey` 与 `keyLast4`，永不返回 Key 明文、密文、IV 或 authTag。
- `agent_runs.configuration` 快照中 `model` 只保存 `provider`、`model`、`modelConnectionId`、`apiProtocol`，Worker 每次运行时才从数据库解密；日志只记录错误 code 与请求 ID。

### 3. 连接归属隔离与生命周期

- 用户连接默认仅本人可用：列表/详情/编辑/删除/连接测试解密均带 `owner_id` 条件。
- Bot 绑定连接时 `canonicalizeModelForOwner` 要求连接属于该 Bot 拥有者且 `enabled = true`。
- **Worker 每次执行**调用 `loadDecryptedForAgent(agentId, connectionId)`，联查 `agents` 行强制 `connection.owner_id = agents.owner_id` 且连接启用——即使有人在数据库里手工把连接 ID 塞给另一个人的 Bot 也会失败关闭。
- 连接停用或解密失败后 run 以新失败码 `MODEL_CONNECTION_UNAVAILABLE` 落库，前端映射为中文「模型连接已失效或密钥不可用」，绝不静默切换其他密钥。
- 删除连接时，若仍有 `enabled = true` 的本人 Bot 引用该连接（通过兼容历史双编码 JSONB 的 `configuration->'model'->>'modelConnectionId'` 查询判断），返回 `409 MODEL_CONNECTION_IN_USE`；Bot 归档后允许删除。历史归档 Bot 若再次启用会重新走模型绑定校验。

### 4. `baseUrl` SSRF 防护

- 默认仅允许 `https:`，拒绝 URL 内嵌用户名/密码、query、fragment；去除末尾斜杠。
- 始终拦截云元数据主机名与链路本地/元数据 IP（`169.254.0.0/16`、`fd00:ec2::254` 等），即使开启私网开关也不放行。
- 未开启 `MODEL_ALLOW_PRIVATE_BASE_URL=true` 时拒绝回环、RFC1918 私网、CGNAT、IPv6 ULA/链路本地地址（含 DNS 解析后的所有 A/AAAA 记录及 IPv4-mapped IPv6）。
- 所有模型/连接测试请求统一使用 `guardedFetch`（`redirect: "error"`）禁止跨站跳转绕过校验。
- 已知残余边界：DNS 校验与真实 HTTP 连接之间存在理论 TOCTOU 窗口（校验后 IP 变化）；已在任务书与文档记录，生产公网部署默认强制 HTTPS + 域名，私网开关仅本地/内网显式开启。

### 5. 连接测试与离线可验证性

- 连接测试优先请求对应协议的 `{baseUrl}/models` 只读列表端点；若端点不支持列表（非 401/403/429），降级为按所选 `apiProtocol` 的真实模型做一次最小 `generateText` 探测（UI 明确提示测试可能发送最小请求）。
- 上游 401/403 → `MODEL_KEY_INVALID`，404 → `MODEL_NOT_FOUND`，429 → `MODEL_QUOTA_EXCEEDED`，网络/5xx → `MODEL_ENDPOINT_UNREACHABLE` / `MODEL_TEST_FAILED`，前端按稳定 `code` 映射中文文案。
- 自动化测试不消耗真实外部额度：集成与 E2E 测试在本地回环 HTTP 桩服务上精确断言三条路径、鉴权头与真实流式 SSE 事件序列（含 Responses `output_item.added` 打开文本块的要求）。

### 6. 浏览器包边界：`@flockai/shared` 与 `server-security` 子路径分离

`@flockai/sdk` 在浏览器端使用 `withDeadline`（来自 `@flockai/shared`）。将 Node `crypto` / `dns` 模块放进 `shared` 根入口 barrel 会让 Turbopack 客户端图报错 `does not support external modules (request: node:dns/promises)`。

因此 `packages/shared/package.json` 显式声明：

- `"."`：仅浏览器安全通用工具（如 `withDeadline`），单测守卫其源码不含 `node:` 或服务端模块导出；
- `"./server-security"`：仅供服务端 `server`/`worker`/`database`/`agent` 通过公开包名导入，禁止跨包深层相对路径导入。

### 7. 依赖方向补充

`apps/server` 为执行连接测试中的最小协议探测需要构造模型，仅调用 `@flockai/agent` 的纯模型工厂与连接测试函数（不启动 Agent worker/runtime）；已在 AGENTS §3.1 明确该例外。Worker 的数据库感知解析器组装在 `apps/worker/src/resolve-model.ts`，保持 `packages/agent` 不依赖 `database`。

## 影响与后果

- 新增环境变量 `MODEL_CREDENTIALS_SECRET`（server 与 worker 均须一致配置）与 `MODEL_ALLOW_PRIVATE_BASE_URL`（默认 `false`）。`compose.prod.yaml` 与 `.env.example` 已同步。
- 向后兼容：历史无 `modelConnectionId` 的 Bot `configuration.model` 仍是合法 `agentModelSchema`，按 `apiProtocol ?? 默认（openai→openai-responses，anthropic→anthropic-messages）` 或目录条目 `apiProtocol` 解析；历史目录 `AGENT_MODELS` 条目不含 `baseUrl` 时行为不变。
- 非目标：按用途绑定多模型角色、嵌入/向量模型、多 Key 轮询、组织共享连接审批，均不在 MS6-00。
