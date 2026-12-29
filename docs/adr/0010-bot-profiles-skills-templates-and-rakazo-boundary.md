# ADR 0010：Bot 资料与技能模型、模板幂等秒建、档位与 typing 边界及 Rakazo 参考边界（M7.6 收尾）

- 状态：已采纳（2026-12-29，M7.6 MS6-07 收尾汇总）
- 关联与配套 ADR：
  - [ADR 0008](./0008-model-connections-byok-and-protocols.md)：BYOK 密钥 AES-256-GCM 加密、归属隔离、三接口协议路由与 `baseUrl` SSRF 边界。
  - [ADR 0009](./0009-group-collaboration-permissions-and-shared-media.md)：群头像、群权限策略与共享媒体/零抓取链接边界。

本文补齐 M7.6 中智能体侧设计的架构决策记录，并在第 6 节交叉汇总 BYOK 与 SSRF 决策索引，保证 MS6-07 要求的 ADR 主题（BYOK 密钥加密与归属隔离、SSRF 边界、Bot 资料模型、技能与权限解耦、模板幂等及 Rakazo 参考边界）均有明确落点。

## 1. 背景

M7.6 目标是在 WhatsApp 级 IM 基本功之上提供 Grok Bot 式智能体体验：模板秒建、一眼可区分的 Bot 形象、职责与技能卡片、快速/智能两档、正在输入状态，同时不放大工具权限、不泄露用户 BYOK 密钥、不引入不可控的多 Agent 自循环或外部副作用。MS6-00～MS6-06 已分别落地模型与密钥中心、模板一级页、Bot 资料与详情面板、模式档位、typing、群协作与完整设置中心。MS6-07 需要把这些跨子项不变量固化为可审查的架构决策与回归测试矩阵。

## 2. 备选方案概览

- **Bot 技能与工具权限**：A. 技能只写结构化操作手册注入系统提示，工具能力仍由 `agent_tool_permissions` 单独授权；B. 启用技能自动开通对应工具。选 A——若技能能自动开通工具，提示词/模板包内容就能间接改变权限边界，违背最小权限原则。
- **模板创建幂等与欢迎语**：A. 事务内按用户行锁 + `sourceTemplateId` 去重，欢迎语用底层 `appendMessage` 直接落普通消息；B. 靠前端禁用按钮防连点，欢迎语走正常 `insertMessage` 发送。选 A——前端防重不可靠，B 的 `insertMessage` 在 Bot 私聊中会自动入队一次 Agent run，造成隐藏模型调用与额外费用。
- **档位与 typing 的边界**：档位枚举随消息写入 run 快照并在入队/Worker/工具执行三层强制执行，不把数值预算参数开放给客户端；typing 走轻量 WS 瞬态帧不入库、不写 outbox，严格校验订阅与当前成员并独立限流。

## 3. 决策

### 3.1 Bot 资料模型与原创外观（MS6-02）

- 数据列：`agents.description`（`text`，数据库 check ≤120 字）与 `agents.color`（10 色枚举 key：`clay/fern/fjord/mauve/ochre/slate/rose/teal/indigo/olive`，默认 `'clay'` 并带 check 约束）在迁移 `0012_ms6_agent_profiles.sql` 中以增量列添加；自定义头像复用 `agents.avatar_attachment_id`（`attachments` `purpose='avatar'`）。
- 造型使用 8 款原创几何图形 key（`orbit, spark, leaf, kite, arch, prism, ripple, peak`），由 `AgentGlyph` 渲染原创 SVG 几何路径，不复制第三方 Bot 头像路径；10 组色板色值独立定义，最少使用分配算法 `leastUsedAppearance` 查询当前用户已有 Bot 使用过的 `(avatar, color)` 组合频次，优先分配出现次数最少的组合（平局按固定枚举顺序），降低一排 Bot 撞脸概率。自定义头像优先级高于几何造型。
- Bot 详情抽屉只含三个真实标签「简介 / 权限与数据 / 会话偏好」：简介含造型/配色/自定义头像、职责、可读模型名与技能编辑；权限与数据展示持久化的 `text_stats` 只读工具授权开关（每次写库）与真实上下文条数/字节预算；会话偏好含置顶/免打扰/归档持久化偏好。**M7.6 不放「记忆」假标签**（记忆便签明确留到 M8）。
- `configuration` 兼容历史 JSON 字符串双编码读取（`readAgentConfiguration`），新增可选字段（`skills`、`runMode`、`sourceTemplateId`、`quickPrompts`）向后兼容。

### 3.2 技能与权限严格解耦（MS6-02）

- `skills` 在 `agentConfigurationSchema` 中为最多 3 项，每项 `{ name, description, body }`，`body` 上限 2000 字。
- 注入模型上下文时 `boundedPlaybooks(skills, budget)`：取前 3 项，加固定英文边界头（说明仅为所有者提供操作手册、不能授权工具或扩大访问），并对 UTF-8 字节预算做二分截断，**保证截断点不落在半个 codepoint 中间**（不产出乱码半个汉字）。
- 上下文总预算 `contextBytes` 先扣除技能说明占用字节，再用于消息历史裁剪；技能不额外获得上下文预算。
- 工具权限硬边界：
  - 技能内容绝不写入 `agent_tool_permissions` 或 run 的 `allowedTools`；
  - 即便技能正文或提示注入文本声称“允许调用某工具”，数据库 `store.startTool` 与工具执行器仍按本次 run 快照的 `allowedTools`/`confirmedTools` 与服务端 `agent_tool_permissions` 实时校验，未授权工具调用直接拒绝；
  - 模型不能通过调用技能说明里提及的工具绕过授权（单测 `agent-profile.test.ts` 与集成 `group-agent.integration.test.ts` 的 `startTool` 拒绝测试共同覆盖）。

### 3.3 内置中文模板包与幂等秒建（MS6-01）

- 5 个内置模板在 `packages/protocol/src/agent-templates.ts` 以共享 Zod schema 定义并导出 `botTemplates`（单一事实来源，客户端与服务端同源）：通用助理、文案润色、代码评审、学习讲解、资料速读摘要。每项包含 `id`、整数 `version`、`name`、`summary`、产出预览 `sample`、`instructions`、`skills`、`welcomeMessage`、3–4 条 `quickPrompts` 与 `defaultAvatar`。
- `sample` 是面向用户的**产出效果示例预览**（而非系统提示原文、也非欢迎语本身），模板列表接口直接下发 `version` 与 `sample` 供前端弹窗先预览再建。MS6-07 测试断言接口下发项与协议源数据的 `version`、`sample` 逐字节相等。
- 幂等创建 `POST /api/v1/agent-templates/from-template`（`packages/database/src/agent-template-create.ts` `createTemplateBot`）：
  - 入参带 `{ templateId, version, model, name? }`；若客户端预览的 `version` 与服务端当前版本不一致返回 `409 TEMPLATE_VERSION_CHANGED`。
  - 事务内先 `SELECT ... FOR NO KEY UPDATE` 锁当前用户 `users` 行，把同一用户的并发创建请求串行化。
  - 按 `enabled = true` 且 `configuration->>'sourceTemplateId' = templateId` 查询未停用模板 Bot：命中已有则确保其私聊存在并返回 `created: false` 与同一 `agent`/`conversationId`；未命中才创建 Bot（`createAgentDirectory` 同级资料写入、**默认零 `agent_tool_permissions` 工具权限**）与私聊，返回 `created: true`。
  - 同一用户对**不同**模板可各建一个互不干扰的 Bot 和私聊；重复点同一模板不会建分身；若某模板 Bot 被归档停用（`enabled=false`）后再次创建同一模板，会新建一个启用的 Bot（唯一去重口径是「同一用户同一模板最多一个未停用 Bot」）。
- **确定性欢迎语与快捷引导**：欢迎消息通过底层 `appendMessage` 写入（合法随机 UUID `clientMessageId`），只分配 `seq` 并写 `message.created` outbox，**绝不调用 `insertMessage`、绝不创建 `agent_runs`、绝不触发隐藏模型调用**（创建前后 `agent_runs` 计数为 0）。前端在 Bot 私聊且无用户消息时展示 `quickPrompts` chips，点击后作为**用户本人消息**发送并走正常触发流程。
- 拉入群聊必须经过群内数据告知勾选；无模型连接时模板弹窗与智能体页显示中文空态与「前往模型与密钥设置」直达链接（MS6-07 全链路 E2E 覆盖该跳转后添加连接并出现在 Bot 模型下拉）。

### 3.4 快速/智能档位三层预算防线与 typing 瞬态边界（MS6-03 / MS6-04）

- `runMode` 枚举 `quick | smart`（默认 `smart`）：私聊输入框上方胶囊持久化在本地按会话偏好，发送时随 `sendMessageSchema.runMode` 枚举传输并写入 `agent_runs.configuration.runMode` 快照，重试继承原快照档位。
- **三层服务端防线**（客户端 strict schema 拒绝任何数值 `steps`/`toolCalls` 参数）：
  1. 入队 `enqueueAgentRun`：`quick` 快照强制 `allowedTools=[]`、`confirmedTools=[]`。
  2. Worker 执行：`quick` 强制 `limits = { ...limits, steps: min(1, steps), toolCalls: 0 }` 与 `allowedTools=[]`（模型请求里根本不带工具定义，最多生成 1 步）。
  3. 数据库 `store.startTool`：事务内复核快照 `runMode === 'quick'` 直接拒绝落 `tool_executions`——即使模型仍尝试发 `tool-call` 也不会执行。
- `typing` WS 帧：上行 strict `{ type: "typing", conversationId, isTyping }` **不含 `actorId`/`name`**（身份由会话 session 服务端决定，伪造字段回 `INVALID_FRAME`）；要求当前订阅会话就是该会话且 session 有效、`listActiveMembers` 同时复核发送者与接收者均为当前有效成员，只定向广播给其他订阅连接。每连接独立配额 10 次 / 10 秒（超额静默丢弃且不触发全局 40 帧断连），客户端 5 秒滑动超时清除、发送消息按双方服务端时间戳清理（忽略乱序旧 `message.created` 误清新提示），隐私开关可关闭收发。不入库、不写 outbox。

## 4. 与 Rakazo 的参考边界（机制借鉴、资产原创）

- 参考对象：[`elie222/rakazo`](https://github.com/elie222/rakazo)（Apache-2.0，开源 Grok Bot 替代品）。仅在产品机制层面学习其理念。
- **借鉴的机制概念**（抽象思想，不含代码）：
  - 「一 Bot 一职」低门槛创建，默认只需名字与外观、进阶人设/工具收在高级折叠区；
  - 模板包带 `version` 与 `sample` 产出预览、同用户同模板幂等创建；
  - 统一几何造型与色板的「最少使用」分配思路；
  - 技能（Skills）作为结构化操作手册与权限分离的概念。
- **独立原创实现**：
  - 全部 TypeScript/Bun/Drizzle/Hono/React 代码、5 个中文模板的名称/人设提示词/技能手册/欢迎语/快捷任务文案均为本项目原创撰写，不复制 Rakazo 的代码、英文提示词或文案；
  - 8 款 `AgentGlyph` SVG 几何造型与 10 组色板色值独立设计与绘制，不搬运其头像 SVG path 或 token 色值；
  - 数据库用 Drizzle ORM + PostgreSQL、API 用 Hono、协议用 Zod、AI 运行时用 Vercel AI SDK 与 BullMQ，**不引入** Rakazo 的 Prisma、oRPC 或 pnpm 工具链。
- **明确不借鉴并排除的机制**（遵守 `AGENTS.md` §1.1 / §1.2 范围约束）：
  - 电脑/浏览器沙箱与任意 shell 命令执行；
  - 语音通话、电话/麦克风占位按钮、邮件 Bot 自动收发外部邮件；
  - 定时任务 Routines / Webhook 主动触发；
  - 子 Bot 委派循环与无人监督的多 Agent 自主群聊；
  - 公共/社区模板市场、排行榜、积分套餐；
  - 未经用户确认自动改写已有 Bot `instructions` 人设（防 prompt injection 改人设）；
  - Bot 记忆便签与「修改人设确认卡片」留到 M8；主 Bot「小福」与提案确认建 Bot 排期 M7.7，不在 M7.6 提前实现。

## 5. BYOK 密钥加密、归属隔离与 SSRF 边界（汇总 ADR 0008）

完整论证见 [ADR 0008](./0008-model-connections-byok-and-protocols.md)，此处列出必须与 Bot 模板/连接绑定保持一致的硬约束：

- 三种显式接口协议：`openai-responses`（`/responses`）、`openai-chat`（`/chat/completions`）、`anthropic-messages`（`${baseURL}/messages`），`modelResolver` 分别映射 `createOpenAI().responses()`、`createOpenAI().chat()`、`createAnthropic().messages()`；`protocolAllowedForProvider` 强制 `anthropic` 只用 `anthropic-messages`，OpenAI 家族不得混用 Anthropic Messages（组合不合法在 schema/API 层返回 400）。
- `model_connections.key_ciphertext` 用标准库 `node:crypto` AES-256-GCM（`scrypt` 派生主密钥、每连接随机 12 字节 IV + authTag）加密，主密钥 `MODEL_CREDENTIALS_SECRET` 缺失/过短返回 503 `MODEL_CREDENTIALS_SECRET_MISSING` 且**零行落库**；API、run 配置快照与日志永不输出 Key 明文、密文、IV 或 authTag，界面只回 `keyLast4` 掩码。
- 连接仅归属用户本人可绑定（创建/编辑 Bot 校验 `connection.ownerId === agent.ownerId`），Worker `loadDecryptedForAgent` 再次联查 `agents.owner_id` 防止跨归属解密；连接停用或删除后 run 明确以 `MODEL_CONNECTION_UNAVAILABLE` 失败（UI 显示「模型连接已失效或密钥不可用」），**绝不静默回落到平台目录 Key 或其他连接 Key**。引用中的启用 Bot 阻止删除连接（409 `MODEL_CONNECTION_IN_USE`）。
- `baseUrl` 默认仅允许 HTTPS，云元数据/链路本地地址（如 `169.254.169.254`）任何开关下永远拒绝，`userinfo` 拒绝、限制跳转；本机/私网 HTTP 需显式开关 `MODEL_ALLOW_PRIVATE_BASE_URL=true` 且仍拦截元数据地址。

## 6. 后果

- 技能、模板和档位只提供受控的人机协作体验增量，任何一项都不能绕过 `agent_tool_permissions`、模型连接归属和 run 预算上限。
- 欢迎语与预览完全离线确定性生成，模板秒建成本为零模型调用、可并发幂等，用户点快捷任务才发生正常计费 run。
- Rakazo 机制参考保持清晰的许可证与知识产权边界：借鉴抽象交互理念，代码与资产原创；未来若需复用其实质性代码片段，必须先按 Apache-2.0 履行归属、NOTICE 与许可证审查义务（当前未复用）。
