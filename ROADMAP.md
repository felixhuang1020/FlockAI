# FlockAI Roadmap

> Open-source AI Native Messenger
>
> 规划基线：2026-12-28 | 当前阶段：M6 已完成并通过本地与 CI 验证，下一里程碑 M7

本文负责开发顺序、工作拆分、里程碑和验收标准。工程约束以 [AGENTS.md](./AGENTS.md) 为准，产品介绍及实际使用方式见 [README.md](./README.md)。

## 1. 目标与计划原则

FlockAI 的第一版目标是让真人与 AI Agent 在同一个即时通信平台中私聊、群聊和协作。项目采用 Bun Workspaces、TypeScript、Next.js、Hono、Vercel AI SDK、PostgreSQL、Drizzle ORM 等既定技术栈。

- 16 周为目标计划；单人业余开发建议预留额外 4–8 周（合计 20–24 周）。
- 预计每周投入 13–15.5 小时，16 周约 208–248 小时。该估算不是实际工期承诺。
- 先交付垂直切片、再扩展功能；不提前建设复杂基础设施。
- 每个里程碑必须有可演示结果和验证证据；不得只凭代码存在即标记完成。
- M3 结束时 IM 应可独立使用；M5 打通人机私聊；M6 实现人机群协作；M7 达到开源 MVP 发布门槛。
- 范围、架构、安全及重要数据变更遵循 AGENTS.md；不为赶进度降低权限与安全要求。

## 2. 里程碑总览

| ID  | 周期   | 版本目标     | 主要交付物                 | 依赖 | 状态   |
| --- | ------ | ------------ | -------------------------- | ---- | ------ |
| M0  | W1     | v0.0.1       | 可运行的 Bun Monorepo      | 无   | 已完成 |
| M1  | W2     | v0.0.2       | 注册登录、统一身份         | M0   | 已完成 |
| M2  | W3–4   | v0.1.0-alpha | 两人实时私聊               | M1   | 已完成 |
| M3  | W5–6   | v0.1.0       | 完整基础 IM                | M2   | 已完成 |
| M4  | W7–9   | v0.2.0-alpha | 独立 Agent Harness         | M3   | 已完成 |
| M5  | W10    | v0.2.0       | AI 私聊及运行状态          | M4   | 已完成 |
| M6  | W11–13 | v0.3.0       | 人机群聊、@Agent、受控工具 | M5   | 已完成 |
| M7  | W14–16 | v0.4.0       | 可自托管开源 MVP           | M6   | 待启动 |

版本号是发布目标，不代表已经发布。M0/M1 可仅保留内部标签；M3/M5/M6 为可独立体验的版本节点。AGENTS.md 的 P0–P4 与本表对应：P0=M0+M1，P1=M2+M3，P2=M4+M5，P3=M6，P4=M7。

## 3. 逐周执行计划

| 周  | 首要任务                                    | 可见结果                      |
| --- | ------------------------------------------- | ----------------------------- |
| W1  | Workspace、Web/Server 骨架、PG、迁移、CI    | 冷启动成功、Web 调用 /healthz |
| W2  | Better Auth、用户/actor、登录与资料页       | 两个账户可安全登录            |
| W3  | 会话与消息 schema、授权、发送/查询、聊天 UI | 两人私聊、消息落库            |
| W4  | WS 鉴权与推送、seq、幂等、重连、分页        | 双窗口实时同步并恢复历史      |
| W5  | 好友关系、群组成员与角色                    | 创建群、邀请成员、群聊        |
| W6  | 未读/已读、引用、排序、回归测试             | 完整 IM 演示与内部发布        |
| W7  | 模型 resolver、Agent 配置、AI SDK 流式接口  | Mock 与真实模型冒烟测试       |
| W8  | run 状态机、Worker、Redis/BullMQ、outbox    | 可恢复的异步 Agent 执行       |
| W9  | 工具注册/权限、预算、取消、失败、重试       | CLI 或测试驱动的独立 Harness  |
| W10 | 将 Agent 映射为 actor、私聊触发、流式 UI    | 从聊天页创建并使用 Agent      |
| W11 | 群 Agent 成员、结构化 @mention、触发规则    | 真人与 Agent 同群对话         |
| W12 | 群内流式同步、快照恢复、并发和隔离          | 多人看到同一条 AI 回复        |
| W13 | MCP allowlist、工具授权审计、攻防回归       | 受控群协作与端到端演示        |
| W14 | 图片/文件、私有对象存储、附件权限           | 合法成员可访问附件            |
| W15 | 端到端、部署与数据恢复演练、UI 可用性       | 新环境可独立部署              |
| W16 | README 实测、依赖许可、发布清单             | 通过维护者审批后发布 v0.4.0   |

如出现延期，优先推迟增强 UI、暗色模式、次要工具和长期记忆；核心 IM、权限、消息恢复、取消及部署验收不可省略。若 MCP 集成暂无法安全落地，应记录阻塞并由维护者决定是否延后发布或调整范围。

## 4. M0 — 工程初始化（W1）

**目标：** 从空仓库建立可运行、可检查、可重复安装的工程基础。

### 任务

- [x] M0-01 初始化 Git、Bun Workspaces、根 package.json、bun.lock，固定验证过的 Bun 版本。
- [x] M0-02 初始化 apps/web（Next.js App Router、React、Tailwind、shadcn/ui）与 apps/server（Hono + Bun）。
- [x] M0-03 初始化 packages/database、protocol、shared，按需求建立公开 exports。
- [x] M0-04 Compose 提供开发 PostgreSQL；配置 Drizzle 与首次迁移、健康检查。
- [x] M0-05 配置 TypeScript strict、Biome、.gitignore、.env.example、根脚本与 CI。
- [x] M0-06 完成 Web 到 Hono 的健康检查调用，补充实测本地启动文档。

### 验收门槛

- [x] 全新开发环境可安装依赖、启动数据库、应用迁移并运行 Web / Server。
- [x] GET /api/v1/healthz 成功（与路由约定一致）；浏览器可以访问 API。
- [x] typecheck、lint、test、build 及冻结 lockfile 安装在 CI 通过（只运行已定义脚本）。
- [x] 无额外包管理器锁文件、无真实密钥、无伪造功能状态。

### 验证记录

- 本地在干净工作目录通过 `bun install --frozen-lockfile`、`bun run typecheck`、`bun run lint`、`bun run format:check`、`bun run test`（11 项）和 `bun run build`。
- 使用隔离的 PostgreSQL 18.7 容器验证 Compose 启动、空库迁移及重跑。重复迁移后只有一条记录。数据库停止时 `healthz` 保持 200，`readyz` 返回 503；数据库恢复后 `readyz` 返回 200。
- Chromium 验证 Web 发出真实跨源请求、API 停止后的失败反馈、API 恢复后的重试及拒绝未授权的浏览器来源。
- 提交 `ad5e87e` 在 GitHub Actions 的 `ubuntu-latest` runner 上通过冻结安装、类型与格式检查、lint、测试、构建、Compose 启动、重复迁移和 API 健康检查。[CI #52228328359](https://github.com/felixhuang1020/FlockAI/actions/runs/52228328359)
- v0.0.1 尚未打标签。

**当前交付**包括工程骨架、第一份迁移、本地开发指引和 CI 工作流。

## 5. M1 — 用户与认证系统（W2）

**目标：** 两个用户独立登录并进入统一聊天工作区。

- [x] M1-01 Better Auth 服务端配置、session、注册/登录/退出。
- [x] M1-02 users/auth tables、actors 的 human 身份绑定及权限中间件。
- [x] M1-03 GET /me、个人资料及最小化联系人搜索所需模型。
- [x] M1-04 登录页、注册页、保护路由、聊天工作区骨架、个人资料页。
- [x] M1-05 测试 session、非法访问、身份伪造、CSRF/CORS 配置及输入校验。

### 验收门槛

- [x] 用户 A/B 可以注册、登录、退出及修改资料，刷新保持有效 session。
- [x] 未登录请求被拒绝，用户不能假冒其他 actor 或读取其他用户私有配置。
- [x] 认证失败反馈清晰；登录状态来源于真实服务端结果。

### 验证记录

- 在 macOS arm64 和 Bun 1.4.5 上通过冻结安装、`typecheck`、`lint`、`format:check`、12 项单元测试和生产构建。
- PostgreSQL 18.7 空库可迁移，只有 M0 迁移的数据库可升级到 M1。重复迁移后仍只有两条 Drizzle 记录。
- 6 项 PostgreSQL 集成测试通过，覆盖并发 actor 绑定、资料隔离、会话退出与过期、身份伪造、CSRF、CORS、HTTPS Cookie、请求体限制和登录限流。
- 1 项 Chromium 双用户 E2E 通过，覆盖工作区保护、注册、刷新、资料修改、退出和重新登录。
- 提交 `0bc4177` 在 GitHub Actions 的 `ubuntu-latest` 上通过冻结安装、类型与格式检查、lint、12 项单元测试、构建、重复迁移、6 项 PostgreSQL 集成测试和 API 健康检查。[CI #52230193337](https://github.com/felixhuang1020/FlockAI/actions/runs/52230193337)
- v0.0.2 尚未发布。

**交付**包括 Auth 与 actor 基础、可登录的 Web 工作区和认证回归测试。

## 6. M2 — 即时通信核心（W3–4）

**目标：** 完成最小真人聊天闭环，PostgreSQL 为事实来源。

- [x] M2-01 conversations、conversation_members、messages、outbox_events 建模及迁移。
- [x] M2-02 私聊唯一性、会话成员授权、seq 分配及 clientMessageId 幂等发送。
- [x] M2-03 会话列表、创建私聊、历史消息游标分页、消息发送 API。
- [x] M2-04 Hono/Bun WebSocket 握手鉴权、授权订阅、事务提交后事件推送。
- [x] M2-05 packages/sdk 客户端、消息时间轴、编辑器、乐观发送与确认对账。
- [x] M2-06 heartbeat、断线重连/恢复、消息事件去重、异常状态、并发测试。

### 验收门槛

- [x] 两个浏览器上下文可以实时发送和接收消息；刷新后历史顺序一致。
- [x] 重复请求不生成重复消息；并发私聊创建不产生重复会话。
- [x] 断线后通过 seq 和历史补拉恢复消息。
- [x] 非成员不能读取、发送、订阅或伪造发送者；失败不得显示发送成功。

### 验证记录

- macOS arm64、Bun 1.4.5 上通过冻结安装、`typecheck`、`lint`、`format:check`、14 项单元测试和生产构建。
- PostgreSQL 18.7 空库可迁移。已有 M1 的数据库可升级并保留账户、有效会话和 Actor ID，重复执行后仍只有三条 Drizzle 迁移记录。
- 13 项 PostgreSQL 集成测试通过，其中 7 项 M2 测试覆盖并发建聊和发送、幂等冲突、事务回滚、序号精度、分页、权限、登出撤销及 outbox 重试。
- 2 项 Chromium E2E 通过，覆盖 M1 认证回归和 M2 双用户实时私聊。断线期间的消息按序补回，发送失败重试沿用原消息 ID，刷新后历史一致。
- 提交 `aaf5fa5` 在 GitHub Actions 的 `ubuntu-latest` 上通过冻结安装、类型与格式检查、lint、14 项单元测试、构建、重复迁移、13 项 PostgreSQL 集成测试和 API 健康检查。[CI #52233378340](https://github.com/felixhuang1020/FlockAI/actions/runs/52233378340)
- 生产 WSS 代理待验证。v0.1.0-alpha 尚未发布。

**交付**包括纯文本双用户私聊、持久化、共享协议、REST/WS 使用说明、双用户 E2E 和 [M2 投递设计](./docs/adr/0001-m2-message-delivery.md)。

## 7. M3 — 完整基础 IM（W5–6）

**目标：** 形成可独立体验的基础即时通信产品。

- [x] M3-01 联系人搜索、好友申请/接受/拒绝、好友列表。
- [x] M3-02 群聊创建、成员邀请/移除、owner/admin/member 权限。
- [x] M3-03 群聊消息实时推送、成员变更后的订阅撤销。
- [x] M3-04 lastReadSeq、已读与未读计数、会话排序。
- [x] M3-05 引用/回复、基础安全 Markdown、发送错误反馈和历史滚动。
- [x] M3-06 并发、权限、断线、安全渲染回归测试及 IM 内部体验。

### 验收门槛

- [x] 好友、私聊、群聊、邀请及移除完整可用。
- [x] 群组角色限制正确；被移除成员立即失去相应实时订阅与访问权限。
- [x] 未读计数与读游标一致，引用目标必须同会话且可见。
- [x] 核心 IM 集成与多人 E2E 通过。

### 验证记录

- macOS arm64、Bun 1.4.5 上通过冻结安装、类型检查、lint、格式检查、14 项单元测试和生产构建。
- PostgreSQL 18.7 空库可迁移。M2 升级保留旧会话、有效登录与纯文本消息，读游标从会话当前序号初始化。重复迁移仍为四条 Drizzle 记录。
- 17 项 PostgreSQL 集成测试通过，覆盖 M1/M2 回归、并发好友申请、群权限、入群历史边界、待投递消息撤权、未读与读游标，以及 HTTP 和 WebSocket 的引用隐藏。
- 3 项 Chromium E2E 通过，覆盖认证、双用户私聊断线恢复，以及三用户群聊、好友邀请、管理员移除、已读、引用和 Markdown 安全渲染。
- 提交 `b81cdee` 在 GitHub Actions 的 `ubuntu-latest` 上通过冻结安装、类型检查、lint、格式检查、14 项单元测试、构建、重复迁移、17 项 PostgreSQL 集成测试和 API 健康检查。[CI #52273980330](https://github.com/felixhuang1020/FlockAI/actions/runs/52273980330)
- 生产 WSS 代理待验证。v0.1.0 尚未发布。

**交付**包括好友、群聊、权限撤销、已读与未读、引用回复和安全 Markdown。[群成员授权设计](./docs/adr/0002-m3-group-visibility.md)

## 8. M4 — Agent Harness（W7–9）

**目标：** 使用 Vercel AI SDK 构建可独立测试的会话原生 Agent runtime。

- [x] M4-01 agents、agent_tool_permissions、agent_runs、tool_executions schema。
- [x] M4-02 packages/agent 实现配置、model resolver、AI SDK 流式调用、上下文裁剪及预算。
- [x] M4-03 apps/worker、Redis、BullMQ 与 Bun 兼容性验证，任务提交和 outbox 投递。
- [x] M4-04 run 状态机、Harness 内占位、流式快照、最终输出及事件持久化、租约/幂等、失败恢复。
- [x] M4-05 packages/tools 定义工具 schema、只读示例、权限检查、超时、审计。
- [x] M4-06 取消、最大轮次、token/时长/工具次数限制、有限重试。
- [x] M4-07 Mock 模型与工具测试；OpenAI 和 Anthropic 适配经离线实例化验证。真实模型冒烟未执行。

### 验收门槛

- [x] 可通过测试入口独立创建、执行和取消 Agent run。
- [x] 多轮工具调用、上下文预算、流式输出、终态及用量记录正确。
- [x] 重复队列投递/worker 中断不导致不受控副作用；恢复后状态一致。
- [x] 不合法的工具输入、跨会话资源访问及提示注入不能绕过服务端授权。

### 验证记录

- macOS arm64、Bun 1.4.5 上通过冻结安装、类型检查、lint、16 项单元测试及 Server、Worker、Web 构建。项目文件格式检查通过，已存在的未跟踪 `docs/UI-NOTES.md` 仍有格式差异。
- PostgreSQL 18.7 空库迁移、M3 数据升级及重复迁移通过。升级夹具保留两个有效登录会话、两个 Actor、一个私聊和一条消息，最终有五条迁移记录。Drizzle 复查未生成额外迁移。
- 使用 Redis 7.4.9、BullMQ 6.9.3 和真实测试 PostgreSQL 通过 26 项集成测试，其中 9 项覆盖 M4。验收包括多轮工具与流式快照、跨会话隔离、取消及超时、租约过期恢复、并发去重、Redis 暂停后的恢复、工具撤权和预算限制。独立 Worker 构建产物通过本地启动和 SIGTERM 退出验证。
- 本地工作区通过 4 项 Chromium 回归。其中新增的无 JavaScript 表单保护测试属于单独的 UI 变更，另外三项覆盖认证、私聊和群聊。真实模型冒烟按本阶段约定未执行。
- 提交 `67dd5c5` 在 GitHub Actions 的 Ubuntu 26.04 runner 上通过冻结安装、类型检查、lint、格式检查、16 项单元测试、构建、Compose 启动、重复迁移、26 项 PostgreSQL 与 Redis 集成测试及 API 健康检查。工作流报告 `actions/checkout@v4` 的 Node.js 20 弃用警告。Chromium 回归在本地运行。[CI #52287717475](https://github.com/felixhuang1020/FlockAI/actions/runs/52287717475)

**交付**包括独立 Agent 核心、Worker、只读工具、两种模型适配和离线回归测试。占位、输出快照、终态和事件保存在 Harness 中。AI 私聊仍在 M5。v0.2.0-alpha 尚未发布。[M4 Harness ADR](./docs/adr/0003-m4-agent-harness.md)

## 9. M5 — AI 私聊（W10）

**目标：** 将 Agent 作为统一 IM 的一等成员，而非独立聊天系统。

- [x] M5-01 Agent 创建、读取、编辑、归档，以及头像、名称、人设、模型与权限配置。
- [x] M5-02 Agent actor 绑定，创建人机私聊；仅由真人消息触发 run。
- [x] M5-03 复用 IM 消息时间轴，显示流式 delta、工具安全摘要、run 状态。
- [x] M5-04 支持取消、失败重试、刷新恢复及 run 快照/最终结果对账。
- [x] M5-05 私聊端到端测试和注入/权限回归。

### 验收门槛

- [x] 用户能够配置 Agent 并像真人联系人一样发起会话。
- [x] AI 和真人消息使用统一会话及消息协议。
- [x] 刷新、取消、超时和重试状态正确；不会永久 streaming。
- [x] 用户不能读取不属于自己的 Agent 配置或密钥。

### 验证记录

- macOS arm64、Bun 1.4.5 上通过冻结安装、类型检查、lint、16 项单元测试及 Server、Worker、Web 构建。项目文件格式检查通过。既有的未跟踪 `docs/UI-NOTES.md` 仍有格式差异。
- PostgreSQL 18.7 空库迁移、M4 升级和重复迁移通过，最终七条迁移记录。升级夹具保留登录会话、历史消息及独立 Harness 输出，为既有 Agent 补齐 actor。
- PostgreSQL 与 Redis 集成测试通过 28 项。新增的 M5 测试覆盖并发私聊、触发和回复幂等、事务回滚、历史上下文角色及归档期间的终态提交限制。
- Chromium 通过 5 项本地测试，其中 1 项覆盖双账号 AI 私聊、Agent 配置、流式增量、断线刷新恢复、失败重试、取消、工具摘要、HTTP 与 WS 隔离及归档保留历史。真人认证、私聊及群聊回归通过，其中无 JavaScript 表单保护属于既有本地 UI 变更。
- 真实模型冒烟按约定未执行。与 M6 同提交 `cdc7597` 在 GitHub Actions 的 `ubuntu-latest` runner 上通过冻结安装、类型检查、lint、格式检查、25 项单元测试、构建、重复迁移、37 项 PostgreSQL 与 Redis 集成测试及 API 健康检查。Chromium 回归在本地通过。[CI #52303494624](https://github.com/felixhuang1020/FlockAI/actions/runs/52303494624)
- v0.2.0 尚未发布。

**交付**包括 Agent 管理、所有者专属 AI 私聊、正式消息历史及可恢复的运行状态。人机群聊在 M6。v0.2.0 尚未发布。[M5 AI 私聊 ADR](./docs/adr/0004-m5-agent-private-chat.md)

## 10. M6 — 人机群协作（W11–13）

**目标：** 人类与一个或多个 AI Agent 在同一群中进行受控协作。

- [x] M6-01 群成员允许 agent actor；加入前提示 AI 数据处理范围。
- [x] M6-02 结构化 @mention，明确触发目标与授权上下文，去重且拒绝越权。
- [x] M6-03 同会话同 Agent 串行、受限并发，禁止 AI 消息自动触发其他 AI。
- [x] M6-04 所有授权成员通过 WS 接收同一回复，delta 排序、重连与最终消息对账。
- [x] M6-05 工具安全摘要、敏感结果隔离、MCP allowlist、网络与工具权限。
- [x] M6-06 多人、多 Agent、队列重复、取消竞态和成员移除回归。

### 验收门槛

- [x] 至少两个真人与两个 Agent 可在同一个群聊中协作。
- [x] 仅明确 @ 的 Agent 被触发，每次 run 唯一；不会产生无限触发循环。
- [x] 所有有权成员看到相同最终回复；未授权成员不接收其消息。
- [x] Agent 仅能读取授权会话和允许的工具/资源；MCP 或其他工具不能绕过权限。
- [x] 对有副作用的工具实行明确授权及必要确认。

### 验证记录

- macOS arm64、Bun 1.4.5 上通过 `bun install --frozen-lockfile`、`typecheck`、`lint`（0 警告）、`format:check`、25 项单元测试及 Server、Worker、Web 生产构建。Drizzle `db:generate` 复查输出 `No schema changes`，快照与 schema 一致。
- PostgreSQL 18.7 全新空库连续执行两次迁移均成功且仅有 8 条 Drizzle 记录；既有 M5 测试库与开发库原地升级至 M6（`0007` 纯增量建表与加列）。独立 Worker 构建产物 `apps/worker/dist/index.js` 在迁移后测试库上输出 `AGENT_WORKER_READY` 并以退出码 0 响应 SIGTERM。
- 37 项 PostgreSQL 与 Redis 集成测试全部通过（480 个断言；新增 9 项 M6 测试）。覆盖：仅所有者可添加自己启用的 Agent 且需告知确认、Agent 角色固定为 member、归档拒绝；结构化 `mentionActorIds` 落库、纯文本 @ 不触发、非成员提及拒绝与冲突幂等；同群同 Agent 串行与不同 Agent 并行、AI 文本不触发循环、并发重复领取去重；触发者与 Agent 入群可见边界交集、晚入群 run 404 隔离；全群成员接收有序 `delta`（含 `baseRevision`）与全量快照兜底、成员移除后停止实时与 HTTP 访问且不阻断剩余成员正常回复；触发者/Agent 所有者取消与重试权限、非最新 attempt 拒绝、取消与完成竞态单一终态、Agent 被移除后 `ACCESS_REVOKED` 且不写迟到消息与部分快照；篡改 `allowed_tools` 下未确认/未注册工具仍被拒绝；Worker 端到端验证副作用工具需显式确认、重试未重新确认时不向模型提供副作用工具、公开摘要与 WS 不含工具参数原文、审计接口仅触发者/所有者可读。M1–M5 既有集成回归全部保持通过。
- Chromium 6 项 E2E 全部通过（串行 `workers: 1`，避免各测试文件内嵌不同 mock model 的 Worker 共享全局 `pendingJobs` outbox 互相领取任务；隔离测试 API 的注册/登录窗口配额调至 200，认证限流本身仍由 M1 集成测试覆盖）。新增 M6 E2E 在双浏览器上下文（两个真人）与一个群内的两个 Agent 上完成：邀请 Agent 前的告知勾选与禁用门禁、普通成员添加自己的 Agent、@ 选择器提及、未提及 Agent 不触发、双端共享流式卡片与去重最终消息、工具摘要与 WS 无工具参数原文泄露、非触发者无取消/重试按钮且 API 409、失败重试、跨所有者 @ 触发后由触发者取消、真人提及提示且不产生 run、移除 Agent 后提及拒绝及移除真人成员后实时撤权。
- 真实模型冒烟按约定未执行。提交 `cdc7597` 在 GitHub Actions 的 `ubuntu-latest` runner 上通过冻结安装、类型检查、lint、格式检查、25 项单元测试、构建、重复迁移、37 项 PostgreSQL 与 Redis 集成测试及 API 健康检查（job 用时 44 秒）。工作流仍有 `actions/checkout@v4` 的 Node.js 20 弃用警告（与 M4 相同）。Chromium 6 项 E2E 在本地通过。[CI #52303494624](https://github.com/felixhuang1020/FlockAI/actions/runs/52303494624)
- **已知范围记录（按第 3 节约定提交维护者决策）**：外部第三方 MCP server 的传输连接（stdio / 远程 HTTP MCP）未在 M6 启用，也未引入 MCP 传输依赖；MCP `server`/`tool` 双层 allowlist、副作用开关与超时/标签收敛策略层已实现并测试，默认 allowlist 为空即全拒。是否引入 MCP 传输依赖并开放外部连接需维护者单独审批。SSRF 守卫已实现并单测，Bun `fetch` 的 DNS 校验与建连间 TOCTOU 窗口已记录在 ADR，因此模型默认不暴露任意 URL 网络工具。

**交付：** 人机群协作本地可体验版本（群 Agent 成员、结构化 @mention、群内共享流式回复、受控工具与审计、取消/重试）、核心人机协作 E2E 与安全回归及 [M6 ADR](./docs/adr/0005-m6-group-collaboration.md)。v0.3.0 尚未发布。

## 11. M7 — 开源 MVP 发布（W14–16）

**目标：** 可实际使用、可独立部署、安全边界清晰的开源 MVP。

- [ ] M7-01 S3/MinIO 图片与附件；对象归属、类型/大小校验、私有下载授权。
- [ ] M7-02 响应式工作区、无障碍、错误/空/加载态；暗色模式视进度安排。
- [ ] M7-03 安全复核：CSRF、CORS、XSS、IDOR、密钥、限流、文件、网络工具。
- [ ] M7-04 Compose 完整部署、迁移、健康检查、日志、非 root 镜像、备份恢复。
- [ ] M7-05 全量自动化回归、双/多用户 E2E、故障恢复演练。
- [ ] M7-06 README 实测更新、环境配置、贡献指南、安全报告渠道、截图、许可证审查。
- [ ] M7-07 发布审批、Release Notes、已知限制、维护者确认后打标签与公开发布。

### 验收门槛

- [ ] 全新环境按 README 能完成部署、注册、私聊、群聊、AI 私聊和群 @Agent。
- [ ] 所有安全关键及核心路径测试通过；无已知阻塞性缺陷。
- [ ] 故障恢复、数据备份与迁移步骤经过演练。
- [ ] README 不宣称未实现能力；正式许可、依赖合规及安全报告方式已确认。
- [ ] 维护者批准发布后才可公开 v0.4.0。

**交付：** FlockAI MVP、部署配置、完整文档、测试报告及经批准的 GitHub Release。

## 12. 每周工作与跟踪方式

建议使用 GitHub Milestones 对应 M0–M7，使用 issue 记录每个任务 ID；状态：Todo / In progress / Review / Done / Blocked。一个 issue 尽量对应可验证的小变更。

单个任务模板：

```markdown
## 目标

关联里程碑 / 任务 ID：

## 范围

需要修改的模块：
不在范围内：

## 验收标准

- [ ] 可复现的行为或测试
## 验证

命令与结果：

## 风险 / 变更影响

迁移、权限、配置或兼容性：
```

- 每周开始确定 2–4 个可交付 issue，先做主要链路。
- 工作日处理小任务、源码阅读与测试；周末处理跨模块集成及演示。
- 每周结束记录实际进度、阻塞、已验证命令和下周计划。
- 里程碑未满足关键验收门槛时保持未完成，不以日期或提交数量代替验收。
- 发布记录须区分已实现、未实现、已知限制及未验证项。

## 13. MVP 之后

| ID     | 候选方向                     | 进入条件                         |
| ------ | ---------------------------- | -------------------------------- |
| M8     | 长期记忆、知识库             | 数据隔离、记忆权限与删除策略明确 |
| M9     | 任务管理、定时任务、后台执行 | 生命周期、费用与用户授权可控     |
| M10    | 受控多 Agent 协作            | 防循环、监督及执行预算成熟       |
| M11    | Tauri 桌面端                 | Web、协议和 SDK 稳定             |
| M12    | Expo 移动端                  | 同步、通知与移动端安全策略成熟   |
| M13    | 音视频与语音                 | 单独设计媒体、安全及隐私方案     |
| M14    | 企业功能和组织权限           | 出现真实团队需求                 |
| v1.0.0 | 稳定正式版                   | 实际用户验证、升级兼容和持续维护 |

以上均不是 MVP 发布的前置条件；不做无授权的自动化执行，不因后续设想扩大当前范围。
