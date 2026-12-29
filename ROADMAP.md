# FlockAI Roadmap

> Open-source AI Native Messenger
>
> 规划基线：2026-12-29 | 当前阶段：M0–M7 已完成；**M7.5（会话基本功、原创视觉与中文统一）已实现并通过本地全量测试与截图自检**，下一步待维护者评审新版截图并决定发布与许可证（未添加 LICENSE、未打标签、未公开发布）。**M7.6（目标 v0.4.1）进行中：`MS6-00` 模型与密钥、`MS6-01` 模板秒建、`MS6-02` 资料与详情面板、`MS6-03` 模式档位、`MS6-04` 正在输入状态、`MS6-05` 群协作深化与共享媒体面板、`MS6-06` 完整设置中心已完成本地实现与全量测试；**MS6-07 测试与文档（覆盖矩阵、ADR 0010 与桌面/移动端截图）也已完成本地实现与全量测试**——M7.6 全部任务项已完成本地闭环，待维护者视觉评审、许可证决定与发布审批**；后续为 **M7.7（主智能体「小福」与提案确认建 Bot，目标 v0.4.2）**

本文负责开发顺序、工作拆分、里程碑和验收标准。工程约束以 [AGENTS.md](./AGENTS.md) 为准，产品介绍及实际使用方式见 [README.md](./README.md)。

## 1. 目标与计划原则

FlockAI 的第一版目标是让真人与 AI Agent 在同一个即时通信平台中私聊、群聊和协作。项目采用 Bun Workspaces、TypeScript、Next.js、Hono、Vercel AI SDK、PostgreSQL、Drizzle ORM 等既定技术栈。

- 16 周为目标计划；单人业余开发建议预留额外 4–8 周（合计 20–24 周）。
- 预计每周投入 13–15.5 小时，16 周约 208–248 小时。该估算不是实际工期承诺。
- 先交付垂直切片、再扩展功能；不提前建设复杂基础设施。
- 每个里程碑必须有可演示结果和验证证据；不得只凭代码存在即标记完成。
- M3 结束时 IM 具备基础持久化闭环；M5 打通人机私聊；M6 实现人机群协作；M7 完成附件与自托管底座。
- **2026-12-28 产品目标校准**：产品形态锚定为「WhatsApp 级即时通信基本功 + Grok Bot 式智能体体验」。M7 虽完成技术底座，但维护者评审确认当前聊天体验、视觉与文案尚未达到开源 MVP 发布线。**v0.4.0 发布顺延至 M7.5 完成后**，M7.6 在 v0.4.1 深化智能体与群协作体验。详细差距核对见 [产品体验差距报告](./docs/product-experience-audit.md)。
- 体验类验收必须看真实界面与真实交互（Playwright 截图人工评审 + 双用户 E2E），不能只靠接口 200 或代码存在标记完成。
- 范围、架构、安全及重要数据变更遵循 AGENTS.md；不为赶进度降低权限与安全要求。

## 2. 里程碑总览

| ID   | 周期   | 版本目标       | 主要交付物                                     | 依赖 | 状态                             |
| ---- | ------ | -------------- | ---------------------------------------------- | ---- | -------------------------------- |
| M0   | W1     | v0.0.1         | 可运行的 Bun Monorepo                          | 无   | 已完成                           |
| M1   | W2     | v0.0.2         | 注册登录、统一身份                             | M0   | 已完成                           |
| M2   | W3–4   | v0.1.0-alpha   | 两人实时私聊                                   | M1   | 已完成                           |
| M3   | W5–6   | v0.1.0         | 完整基础 IM                                    | M2   | 已完成                           |
| M4   | W7–9   | v0.2.0-alpha   | 独立 Agent Harness                             | M3   | 已完成                           |
| M5   | W10    | v0.2.0         | AI 私聊及运行状态                              | M4   | 已完成                           |
| M6   | W11–13 | v0.3.0         | 人机群聊、@Agent、受控工具                     | M5   | 已完成                           |
| M7   | W14–16 | v0.4.0（顺延） | 私有附件与自托管底座                           | M6   | 技术底座完成，发布顺延至 M7.5 后 |
| M7.5 | W17–19 | v0.4.0         | 会话基本功、原创视觉与中文统一                 | M7   | 本地验收完成，待维护者评审发布   |
| M7.6 | W20–22 | v0.4.1         | 模型密钥、模板、外观详情、档位、typing、群协作 | M7.5 | 本地闭环完成（MS6-00–07）        |
| M7.7 | W23–24 | v0.4.2         | 主智能体「小福」与对话式提案确认建 Bot         | M7.6 | 待启动                           |

版本号是发布目标，不代表已经发布。M0/M1 可仅保留内部标签；M3/M5/M6 为可独立体验的版本节点。AGENTS.md 的 P0–P4 与本表对应：P0=M0+M1，P1=M2+M3，P2=M4+M5，P3=M6；P4（开源 MVP）现在由 **M7 + M7.5** 共同构成（M7.5 完成前不发 v0.4.0）。原 W1–W16 为计划估算，M7.5–M7.7 周数同样为估算而非日期承诺。

## 3. 逐周执行计划

| 周                | 首要任务                                                                                      | 可见结果                                              |
| ----------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| W1                | Workspace、Web/Server 骨架、PG、迁移、CI                                                      | 冷启动成功、Web 调用 /healthz                         |
| W2                | Better Auth、用户/actor、登录与资料页                                                         | 两个账户可安全登录                                    |
| W3                | 会话与消息 schema、授权、发送/查询、聊天 UI                                                   | 两人私聊、消息落库                                    |
| W4                | WS 鉴权与推送、seq、幂等、重连、分页                                                          | 双窗口实时同步并恢复历史                              |
| W5                | 好友关系、群组成员与角色                                                                      | 创建群、邀请成员、群聊                                |
| W6                | 未读/已读、引用、排序、回归测试                                                               | 完整 IM 演示与内部发布                                |
| W7                | 模型 resolver、Agent 配置、AI SDK 流式接口                                                    | Mock 与真实模型冒烟测试                               |
| W8                | run 状态机、Worker、Redis/BullMQ、outbox                                                      | 可恢复的异步 Agent 执行                               |
| W9                | 工具注册/权限、预算、取消、失败、重试                                                         | CLI 或测试驱动的独立 Harness                          |
| W10               | 将 Agent 映射为 actor、私聊触发、流式 UI                                                      | 从聊天页创建并使用 Agent                              |
| W11               | 群 Agent 成员、结构化 @mention、触发规则                                                      | 真人与 Agent 同群对话                                 |
| W12               | 群内流式同步、快照恢复、并发和隔离                                                            | 多人看到同一条 AI 回复                                |
| W13               | MCP allowlist、工具授权审计、攻防回归                                                         | 受控群协作与端到端演示                                |
| W14               | 图片/文件、私有对象存储、附件权限                                                             | 合法成员可访问附件                                    |
| W15               | 端到端、部署与数据恢复演练、UI 可用性                                                         | 新环境可独立部署                                      |
| W16               | README 实测、依赖许可、发布清单                                                               | 通过维护者审批后发布 v0.4.0                           |
| M7.5（约 W17–19） | 会话摘要/置顶/回应/撤回/转发/搜索、引用跳转、灯箱、原创视觉重构、中文术语字典化、基础设置中心 | 界面观感与聊天基本功对齐 WhatsApp 范式，中文文案统一  |
| M7.6（约 W20–22） | 独立智能体中心、模式档位、typing、群权限与共享媒体、完整设置、英文语言包                      | Grok Bot 式智能体体验与人机群协作深化                 |
| M7.7（约 W23–24） | 每用户专属主智能体、对话式提案卡与确认建 Bot、首任务草稿与无模型确定性降级                    | 用户通过主 Bot 对话把想法整理成一键确认创建的新智能体 |

如出现延期，优先推迟次要工具、长期记忆和 M7.6 的非阻断增强；核心 IM 基本功（M7.5 的摘要/撤回/回应/搜索等）、权限、消息恢复、取消、部署安全与中文文案统一不可省略。若 MCP 集成暂无法安全落地，应记录阻塞并由维护者决定是否延后发布或调整范围。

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

- [x] M7-01 S3/RustFS 图片与附件；对象归属、类型/大小校验、私有下载授权。
- [x] M7-02 响应式工作区、无障碍、错误/空/加载态；暗色模式视进度安排。
- [x] M7-03 安全复核：CSRF、CORS、XSS、IDOR、密钥、限流、文件、网络工具。
- [x] M7-04 Compose 完整部署、迁移、健康检查、日志、非 root 镜像、备份恢复。
- [x] M7-05 全量自动化回归、双/多用户 E2E、故障恢复演练。
- [x] M7-06 README 实测更新、环境配置、贡献指南、安全报告渠道、截图、许可证审查。
- [ ] M7-07 发布审批、Release Notes 定稿、维护者确认后打标签与公开发布。（Release Notes 草稿与已知限制已写入 `docs/releases/v0.4.0.md`，待维护者审批）

### 验收门槛

- [ ] 全新环境按 README 能完成部署、注册、私聊、群聊、AI 私聊和群 @Agent。（全新空卷容器冷启动、注册、真人私聊、群聊与图片附件已实测通过；容器栈内真实模型「AI 私聊和群 @Agent」未执行——真实模型冒烟消耗外部额度需维护者显式授权，AI 私聊与群 @Agent 已通过本地 mock 模型全套 Playwright E2E。）
- [x] 所有安全关键及核心路径本地测试通过；无已知阻塞性缺陷。（M7 提交后的 GitHub Actions CI 待维护者推送后生成。）
- [x] 故障恢复、数据备份与迁移步骤经过演练。
- [ ] README 不宣称未实现能力；正式许可、依赖合规及安全报告方式已确认。（README 如实标注范围、依赖许可审查已完成；正式 `LICENSE` 入库、GitHub Private Vulnerability Reporting 开启与许可证最终确认待维护者执行。）
- [ ] 维护者批准发布后才可公开 v0.4.0。（当前未打标签、未发布。）

### 验证记录

- **基线与存储切换**：开始 M7 前复测 M6：typecheck、lint、format:check、25 项单元测试与 37 项 PostgreSQL/Redis 集成测试通过。按维护者指示将对象存储从 MinIO 全面改为 RustFS（`rustfs/rustfs:1.1.0`，镜像 OCI label `license: Apache-2.0` 已核实），更新 `AGENTS.md`、`README.md`、`compose.yaml` 与代码；Bun 内置 `Bun.S3Client` 经实测完成 RustFS 建桶、CORS、预签名 PUT/GET、Range 读取、`stat` 和删除，**M7 未新增第三方 npm 运行时依赖**。
- **迁移与数据模型**：新增 `0008_m7_attachments.sql`（仅新建 `attachments` 表、条件唯一索引与检查/复合外键约束）。在独立测试库 `flockai_test`（PostgreSQL 18.7）原地升级成功，`openReadinessProbe` 同步要求 `flockai.attachments` 存在；`bun run db:generate` 无待生成变更。`server` 启动只在桶不存在时创建，显式建桶/CORS 由 `storage:init` / Compose `init` 负责，避免日常重启覆盖桶配置。
- **本地全量静态与自动化测试**（macOS arm64、Bun 1.4.5）：
  - `bun run typecheck` 通过；`bun run lint` 0 警告；`bun run build` 通过（Server 自包含 `index.js`、`init-storage.js`、`cleanup-attachments.js`、`migrate.js`；Worker 改为全量打包单文件，实测启动输出 `AGENT_WORKER_READY`、SIGTERM 退出码 0；Next `standalone` 构建成功并实测用 Bun 运行 `server.js` 返回 200 及安全响应头）。
  - 单元测试 31 项通过（含文件名路径穿越/控制字符净化、PNG/JPEG/GIF/WebP/PDF 魔数、`text/plain` 严格 UTF-8 与控制字节拒绝、S3/附件限额配置边界、错误响应不泄露连接串/密钥且带安全响应头）。
  - PostgreSQL 18.7 + Redis 7.4.9 + RustFS 1.1.0 集成测试 **44 项全部通过（620 个断言）**，其中 M7 新增 7 项附件集成测试：图片+文件上传/消息 parts 与 `attachments` 元数据/WS `message.created` 同步/预签名下载 `response-content-type` 覆盖与字节一致；HTML 伪装 PNG 拒绝并从桶删对象、含 NUL 文本拒绝、声明小尺寸实际 PUT 超 2 MiB 拒绝、路径穿越文件名净化；所有权隔离/附件单次绑定/未就绪不可绑定/未登录 401/跨来源 Origin 403；群 `visibleAfterSeq` 晚入群下载 404、入群后可见、成员移除后立即 404；5 个附件超上限 400 与空消息 400；桶 CORS 仅允许 `APP_ORIGIN`（预检放行本站、拒绝外部 Origin）；孤儿附件清理先删对象后删行且不碰已绑定或新上传对象。
  - Playwright Chromium **7 项 E2E 全部通过（串行 `workers: 1`，44.2 秒）**：M1–M6 的 6 项全部保持通过，新增 M7 附件 E2E 在双账号（含移动端 390×844 视口）+ 非成员第三人上通过浏览器直传 RustFS 完成图片/文本发送、对端 `naturalWidth=1` 图片加载、授权下载与字节一致、非成员 404、移动端无横向溢出、伪造 MIME 界面报错禁发及移除失败附件后错误清除。
- **安全与可用性加固**：API 与 Next 均下发 `X-Content-Type-Options: nosniff`、frame 拒绝、Referrer-Policy 等头并关闭 `X-Powered-By`；Caddy 下发 HSTS（生产 `includeSubDomains`），存储域强制 `nosniff`。下载非图片固定 `application/octet-stream`。全局 `:focus-visible` 可见焦点、`prefers-reduced-motion` 支持、无障碍加载 `loading.tsx` 与 `role="alert"` 错误边界；流式文本不在 `role="status"` 内逐 token 打断读屏。附件无杀毒引擎、MCP 外部传输未开放等边界已在 README/SECURITY/ADR 如实披露。
- **非 root 自托管 Compose 实测**（`compose.prod.yaml` + `docker/compose.local.yaml`，项目 `flockai-m7-https`，全新空卷从零冷启动）：
  - `init` 退出码 0（迁移 + 建桶 + CORS），其余 7 个长驻容器全部 healthy；所有内部端口（PG、Redis、RustFS、Server、Web）均未映射到宿主机，仅回环映射 Caddy `127.0.0.1:8443`/`8444`。
  - 实测容器用户：Server/Worker/Web `uid=1000(bun)`，Caddy `uid=10001(caddy)` 且 `cap_drop: ALL`（镜像剥离二进制 `cap_net_bind_service` 避免非 root exec `EPERM`），RustFS `uid=10001(rustfs)`，Postgres 进程 `uid=999`；Redis 无密码连接返回 `NOAUTH`；匿名经 Caddy 请求桶内对象返回 403。`web` 运行镜像经 `find` 核实不含 `sharp`/`@img`（不分发 LGPL libvips）。
  - `bun run smoke:deployment`（`BASE_URL=https://localhost:8443 SELF_SIGNED_TLS=1`）对运行中的生产容器栈通过：HTTPS `healthz`/`readyz` 200（经 CA 校验），双浏览器注册、`wss://` 私聊实时收发、建群与浏览器直传 `https://localhost:8444` 预签名图片并群内共享加载（`naturalWidth=1`）、成员下载字节一致、非成员 404。实测截图保存为 `docs/images/m7-attachment-group.jpg` 并用于 README。
- **故障恢复演练**：停止 PostgreSQL 后 `readyz` 在轮询内返回 503（`DEPENDENCY_UNAVAILABLE` 带 `requestId`）而 `healthz` 仍 200；重启 PostgreSQL 后 `readyz` 恢复 200。重启 Redis 与 Worker 后 Worker 重新输出 `AGENT_WORKER_READY` 并恢复 healthy（Redis 中断期间仅出现受控 `AGENT_OUTBOX_ERROR` 日志并自动恢复）。
- **备份与恢复演练**：`scripts/backup.sh` 暂停写者 → 归档 RustFS 卷（8.1 MB tar）→ `pg_dump -Fc`（56 KB）→ SHA-256 校验清单，退出后自动恢复 `server`/`worker` 且 `readyz` 1 次轮询恢复 200。`scripts/restore.sh --yes` 恢复到全新库 `flockai_restore` 与新卷 `flockai-m7-restore-vol`，行数完全一致（`users=6 conversations=3 messages=4 attachments=1`），恢复卷全部 21 个文件 SHA-256 与备份归档**逐文件完全一致**；不带 `--force-target` 对非空目标重跑被拒绝（退出码 1）。演练恢复库/卷与临时备份已清理。
- **尚未执行/待维护者操作**：M7 尚未创建 Git 提交或推送（按规范不擅自提交），因此 M7 的 GitHub Actions CI 与线上 Release 均未触发（工作流已加入 RustFS 服务、`TEST_S3_*` 集成环境与服务端 `S3_*` 就绪检查）；真实付费模型冒烟未执行（未获额度授权）。维护者已于 2026-12-28 明确决定**暂不添加 `LICENSE` 文件**（仓库暂不授予开源许可，相关验收项保持未完成，直至后续再次决定）；GitHub 仓库 Private Vulnerability Reporting 开关与 `v0.4.0` 标签发布同样未执行。

### 发布冻结与顺延决定（2026-12-28 维护者评审）

维护者体验评审认为当前聊天功能与 WhatsApp 差距明显、界面观感粗糙且中英文混杂严重，明确本意是 **WhatsApp + Grok Bot** 并要求参考 Teamily AI 核对缺口。因此：

- **v0.4.0 冻结发布，顺延至 M7.5 完成并验收后再评审**；M7-07 保持未勾选，Git 提交/推送、CI、标签与 Release 均未执行。
- 差距核对、中英文实证清单、Teamily 可借鉴与不照搬边界、术语表见 [docs/product-experience-audit.md](./docs/product-experience-audit.md)。M7.5 完成后已生成重构后截图（`docs/images/m7-5-*.jpg`），早期 `m2-*` / `m7-attachment-*` 图片仅作历史记录。
- 正式许可证维持维护者 2026-12-28「暂不添加 `LICENSE`」决定。

**交付：** 私有图片/附件（RustFS/S3）、非 root 全栈 Compose 与 Caddy HTTPS/WSS、安全与无障碍加固、备份/恢复与孤儿清理脚本、部署与恢复手册、`CONTRIBUTING.md`、`SECURITY.md`、[M7 ADR](./docs/adr/0006-m7-attachments-and-deployment.md)、[许可证审查](./docs/license-audit.md) 与 [v0.4.0 草稿 Release Notes](./docs/releases/v0.4.0.md)。v0.4.0 尚未发布。

## 12. M7.5 — WhatsApp 级会话基本功与原创视觉重构（目标 v0.4.0）

**目标：** 消除「工程 demo」观感与核心聊天缺口，让真人打开产品就能按主流即时通信习惯顺畅使用；全站中文文案统一，形成 FlockAI 原创视觉体系。本地功能与测试验收已完成；是否据此发布 v0.4.0 仍需维护者视觉认可与许可证/发布决定。

### 任务拆分

- [x] **MS5-01 会话列表与成员偏好**：新增按成员隔离的 `pinnedAt`、`isMuted`（布尔免打扰开关，未做免打扰时间段）、`archivedAt`、`markedUnread` 与 PATCH `/conversations/:id/preferences`；列表 DTO 补 `lastMessage` 预览（Markdown 纯文本清洗、`[图片]`/`[文件]`/撤回占位与 `unreadMention`）、群成员 `previewNames`（前 4 位）2×2 拼图头像、自己发言「我：」前缀、草稿标识、`置顶` 分组、未读角标、`查看已归档会话` 折叠区与右键菜单（置顶/按当前状态切换标未读或清除未读/免打扰/归档或移出归档，菜单项实时跟随最新列表数据），并支持移动端 500ms 长按唤出同一菜单；采用 `offset`/`nextOffset` 保持置顶排序稳定。
- [x] **MS5-02 消息回应与撤回/删除**：新建 `message_reactions` 表与 `PUT .../reactions`（`{ emoji, active }` 幂等设置，16 个常用表情白名单）、`reaction.updated` 事件按接收者个性化计算 `reactedByMe`；实现**所有人可见的撤回**（发送者 72h 可配时限内、或群主/管理员），撤回清空正文、移除提及与回应、隐藏附件下载并保留「已撤回」占位与 `seq`；不提供未实现的「仅自己删除」假菜单项。详见 ADR 0007。
- [x] **MS5-03 转发、复制与多选**：实现悬停/键盘 `focus-within` 消息操作条与 `⋯` 下拉菜单（引用回复、复制文字、转发、选择多条、撤回）及移动端 `⋯` 入口；「转发给…」对话框服务端逐条复核源消息可见性并克隆 RustFS 对象到新键、新附件行（目标成员可下载副本但不能访问原会话附件 ID），部分失败明确返回明细；多选浮动栏支持批量转发与批量撤回；消息气泡除操作条与 `⋯` 外也支持原生右键在指针位置打开同一菜单，撤回/转发成功反馈为右上角 3 秒自动消失的轻提示。
- [x] **MS5-04 引用跳转、回到底部与图片灯箱**：点击引用块滚动定位并高亮 2.2 秒（未加载原消息时按 `beforeSeq` 翻页补齐，不改变 `reply` 协议结构）；非底部时显示「回到底部 / N 条新消息」悬浮按钮；应用内灯箱支持 Esc、左右方向键切换、原图下载，图片与文件卡片在气泡内对齐。
- [x] **MS5-05 全文消息搜索**：新增会话内 `GET .../messages/search` 与全局 `GET /search/messages`（转义 `%`/`_`/`\`、排除撤回、过滤 `visibleAfterSeq` 与成员状态、复用写限流），历史接口补 `aroundSeq` 窗口；会话头部搜索框实时下拉定位，会话列表搜索框下方同时展示全局匹配消息并跨会话跳转高亮（`next.config.ts` 补齐 `/api/v1/search/:path+` 与 `/api/v1/me/:path+` rewrite）；会话内搜索支持关键词高亮、Esc（焦点还原到搜索按钮）与点击外部关闭；跳到老消息后后台自动 `catchUp` 补齐到最新且不抢滚动位置。
- [x] **MS5-06 时间轴系统消息**：采用独立 `group_notices` 表 + 历史 `notices` 字段（`boundary_seq` 插值合并），建群、邀请、移除、群名/公告修改写入系统通知，**不改变 `messages.seq` 分配、未读计数和 `visibleAfterSeq` 语义**，不触发 Agent；已读状态改为已送达/已读图标（群聊保留已读人数文案供详情与现有测试使用）。
- [x] **MS5-07 输入框与表情/@体验升级**：去除底部工程提示，表情面板支持分类与中文关键词搜索，附件按钮/回车换行简洁提示；支持粘贴文件与拖拽上传（复用 `pickFiles` 同一预校验管线，E2E 用文件选择器验证上传）；@提及支持上下键/回车/Tab/Esc 键盘操作与正文 `@名字` 删除、chip 移除双向同步；未显示麦克风图标；表情面板补齐本地「最近使用」（`localStorage` 最多 12 个、去重，插入表情与回应表情均记录，打开面板清空上次搜索词）；「文字格式」按钮改用直观排版图标。
- [x] **MS5-08 原创视觉体系与骨架重构**：改为 FlockAI 原创海洋蓝 + 中性石板灰令牌（替换原参考 `#087c45`/`#182b23`），去除毛玻璃/光斑/卡片套卡片；落地 64px 导航栏、260–440px 可拖宽会话列表（键盘方向键可调）、平铺消息区与贴边停靠详情面板（移动端抽屉）；统一 `Avatar` 组件支持用户头像图与智能体角标；头部含会话内搜索与详情入口；新增 `GroupAvatar` 2×2 成员首字拼图并用于会话列表、聊天头部与详情面板，品牌 `FlockLogo` 同步统一为海洋蓝；进入有未读的会话时显示 WhatsApp 风格「未读消息」分割线（固定在进入时的首条未读位置，停留期间不随已读上报消失）；自定义上传群头像与拼图角标细节留在 M7.6 群头像项；快捷加人入口在群详情面板内。（注：2026-12-29 维护者指示 UI 直接参考 WhatsApp 界面与图标并增加丰富动画、不再沿用海洋蓝风格，色彩令牌、Logo/图标、涂鸦壁纸与全套弹性微动画已据此焕新，保留三栏/详情抽屉骨架与原创代码图案。）
- [x] **MS5-09 导航、首页与基础设置中心**：导航栏含「会话」「联系人」「智能体」（智能体在 `/workspace` 内独立视图展示完整管理面板，非弹窗内嵌）；`/` 按登录态跳 `/workspace` 或 `/login`，健康检查卡移入 `/settings` 诊断页；新增 `/settings`（账号资料、外观三态浅色/深色/跟随系统、快捷键、服务诊断）与个人头像上传绑定接口（复用图片魔数校验）；主题初始化脚本避免闪烁。
- [x] **MS5-10 群组基础信息**：新增 `conversations.announcement` 与 `PATCH /conversations/:id`（仅真人群主/管理员可改，普通成员改群名返回 403），写系统通知并触发实时同步；右侧成员面板按「智能体 / 成员」分组、带成员搜索与角色徽标；建群弹窗采用宽屏双栏布局：左栏搜索与好友/智能体分组勾选，右栏群名称、可单独移除的已选成员标签、数据告知确认与创建按钮（窄屏自动单栏）。
- [x] **MS5-11 全站中文文案字典化与术语清理**：建立 `apps/web/src/lib/i18n/zh-cn.ts` 与 `fill()` 插值函数；所有 `.tsx` 组件的用户可见 JSX 文本与 `label`/`aria-label`/`placeholder`/`title` **零硬编码中文**（由单测正则强制扫描拦截），字典值英文词白名单测试拦截 `Agent`/`Markdown`/`Actor` 等禁用词；认证与消息发送/附件错误统一按 `code` 映射中文。
- [x] **MS5-12 回归测试、截图与视觉评审准备**：M7.5 后端集成测试共 7 项（`chat-basics.integration.test.ts`，覆盖逐人偏好、个性化 WS 回应、撤回时限/角色/附件 404、转发附件 ACL 隔离、搜索转义/可见边界/撤回排除/aroundSeq、群通知不改用户消息 seq、群改名权限与头像公开范围）与新增三用户浏览器 E2E（`tests/e2e/chat-basics.spec.ts`）；生成浅色桌面、深色桌面与移动端真实截图（见下），并已做一轮截图自检打磨。

### 验收门槛（M7.5）

- [x] 会话列表显示真实最后消息摘要与统一时间/未读，置顶、免打扰、归档、标未读持久化生效且按成员隔离（集成测试通过）。
- [x] 回应、撤回、转发/复制、引用跳转、图片灯箱、全文搜索、系统通知均有服务端权限校验与集成/E2E 通过；非成员与不可见边界在搜索、回应、转发源查询中均被拒绝（集成测试验证）。
- [ ] 首页直接进入聊天/登录；平铺三栏和贴边详情面板落地，无大面积玻璃拟态和卡片套卡片；桌面与移动端截图**经维护者视觉认可**。（自动布局与无横向溢出检查已过，维护者视觉评审待确认。）
- [x] 自动测试证明用户可见文案（含 aria-label）通过中文术语表白名单与零硬编码中文检查；`bun run typecheck`、`lint`、`format:check`、`test`、`test:integration`、`test:e2e`、`build` 本地全量通过。
- [x] 同步更新 ADR（`docs/adr/0007-m7-5-chat-foundation-and-visual-system.md`）、README 与 SDK；正式 `LICENSE` 仍未入库、未宣称已授权开源，未打标签发布。

### 验证记录（2026-12-29）

- **迁移与 schema 一致性**：迁移共 11 条（新增 `0009_m7_5_chat_foundation` 与 `0010_m7_5_outbox_check_sync` 检查约束快照同步）。全新空库连续迁移两次成功且仅 11 条 Drizzle 记录；既有 `flockai_test` 与本地开发库原地升级成功；`bun run db:generate` 输出 `No schema changes`。
- **静态与构建**：macOS arm64、Bun 1.4.5 上通过 `bun run typecheck`、`bun run lint`（0 警告）、`bun run format:check`（158 个文件）、`bun run build`（Server/Worker 自包含产物与 Next standalone Web 构建成功）。
- **单元测试**：`bun run test` 共 **41 项通过（668 个断言）**，包含新增的 `zh-cn.test.ts`（字典插值、英文白名单与禁用词、全量 `.tsx` 组件零硬编码中文 label/JSX 文本扫描）和 `message-utils.test.ts`（通知插值合并、中文时间格式、提及与正文双向同步剪枝）。
- **集成测试**：真实 PostgreSQL 18.7 + Redis 7.4.9 + RustFS 1.1.0 下 `bun run test:integration` **51 项全部通过**，其中 7 项 M7.5 测试覆盖：偏好隔离与置顶/归档/`markRead` 清未读；WS 上同一 `reaction.updated` 事件对触发者 `reactedByMe: true`、对群成员 `false`，撤回清空回应且撤回消息不能再回应；群主撤回成员消息、普通成员撤回他人 403、超窗 409、撤回消息后附件下载对上传者也 404；跨会话转发附件克隆可独立下载且原附件仍对非成员 404；`100%` 通配符转义、晚入群搜索不到入群前秘密、撤回消息从搜索消失、`aroundSeq` 升序上下文、Markdown 预览/引用摘录去除 `**`/链接语法与群 `previewNames`；群通知下首条用户消息仍为 `seq="1"`、群改名成员 403/群主 200 且公告落库、非图片头像申请 400、头像对已登录用户可读匿名 401。M1–M7 既有 44 项全部保持通过。
- **E2E**：Playwright Chromium 串行 `workers: 1` 下 **9 项全部通过（59.3 秒）**（含新增打磨专项 `tests/e2e/m7-5-polish.spec.ts`，7.8 秒通过，覆盖双栏建群与成员标签移除、未读消息分割线驻留、最近使用表情、消息原生右键菜单与引用回复、会话内搜索 `<mark>` 高亮与 Esc/点外关闭、Markdown 摘要不含 `**`、经 Next rewrite 的浏览器全局搜索点击跳转、标为未读↔清除未读标记与归档↔移出归档菜单切换、移动端触控 500ms 长按菜单）。既有认证、附件、私聊断线、好友群、AI 私聊、群 @智能体 7 项在更新为新中文术语选择器后全部通过（M3 标记已读/引用不可见、M5 工具摘要与归档、M6 群协作取消/重试/撤权均无回归）。新增 M7.5 三浏览器上下文 E2E（9–10 秒）覆盖：`/` 登录态跳转、成员 ID 私聊、列表摘要预览、右键菜单置顶分组、双向实时回应聚合与取消、`@`提及外的搜索定位高亮、图片上传与应用内灯箱 Esc 关闭、撤回后双端内容与回应清除、群外新会话中的引用回复点击跳转高亮、表情关键词搜索插入、多选开启与取消、跨会话转发确认、Carol 实时收到新消息、正文无 `Actor ID`/`Markdown`/`Agent` 英文词，以及设置中心外观深色 radio 切换 `.dark`、快捷键与服务诊断页。
- **真实截图**：在本地开发栈（Next dev + 本地 API + 本地 RustFS）用真实账号登录截取 `docs/images/m7-5-workspace-light.jpg`、`docs/images/m7-5-workspace-dark.jpg`（1440×900）与 `docs/images/m7-5-mobile.jpg`（390×844，实测 `scrollWidth <= innerWidth` 无横向溢出）。两轮自检已修正移动端导航折行、图片/文件卡片宽度不一致、状态横条冗余、Logo 旧绿色、Markdown 摘要裸露星号、会话菜单文案状态滞后等问题，最终效果供维护者审阅。
- **修复中发现的实现细节**（已写入 ADR 0007）：独立 `group_notices` 避免系统通知改变 `messages.seq`；`outbox` 检查约束快照需与 schema 同步；撤回后附件下载必须对所有人屏蔽；Next dev 悬浮球遮挡左下按钮故 `devIndicators: false`。真实模型在线冒烟、GitHub CI、正式许可证与发布标签仍按规则未执行（未推送、未获额度授权、维护者决定暂不添加 LICENSE）。

**交付：** M7.5 本地可体验的新版会话基本功、原创平铺视觉与全中文统一界面、对应迁移/协议/SDK/ADR/测试与实测截图。v0.4.0 尚未打标签发布。

## 13. M7.6 — Grok Bot 级智能体体验与人机群协作深化（目标 v0.4.1）

**目标：** 让智能体从「藏在工作台里的配置项」变成开箱即用、体验流畅的一等成员（「一 Bot 一职」，像加同事一样建 Bot），并补齐 typing、群协作面板与个性化设置。目标版本 v0.4.1（许可证与发布仍需维护者审批）。

> **进度（2026-12-29）**：`MS6-00`～`MS6-07` 全部完成本地实现与全量测试（单测 63 / 集成 78 / E2E 18 全过），待维护者视觉评审、许可证决定与发布审批。

> **Bot 设计参考边界（2026-12-29 维护者确认）**：机制上参考了开源项目 [`elie222/rakazo`](https://github.com/elie222/rakazo)（Apache-2.0，Grok Bot 开源替代品）的「一 Bot 一职」、只填名字与外观的极简创建、带 `version`/`sample` 的模板包与幂等创建、统一色板与造型的最少使用分配、技能卡片（结构化操作手册）与记忆作用域分层等理念。**代码、中文提示词、SVG 造型与色板全部独立原创**，不复制其代码/提示词原文/头像路径/色值 token，也不引入其 Prisma、oRPC、Node/pnpm 技术栈。明确不借鉴其电脑/浏览器沙箱与任意 shell、语音通话、邮件 Bot、定时 Routines/Webhook 主动触发、子 Bot 委派与无人监督多 Agent 循环、公共/社区模板市场；**M7.6 不让模型未经用户确认自动改写自身 `instructions`**（防 prompt injection 改人设），Bot 记忆便签与改人设确认卡片明确留到 M8。Rakazo 的主 Bot（首登默认 Bot 通过 `spawn_bot` 创建其他 Bot）按维护者 2026-12-29 决定排入 **M7.7（v0.4.2）**，M7.6 不提前实现。

### 任务

- [x] **MS6-00 模型与密钥配置中心（BYOK 三种接口协议，前置阻断）**：补齐当前只有「管理员改 `.env` `AGENT_MODELS` + `OPENAI_API_KEY`/`ANTHROPIC_API_KEY`、下拉框选模型」而没有界面内模型配置的缺口（当前本地 `.env` 未设 `AGENT_MODELS` 时模型下拉为空且创建按钮禁用）。① **协议与运行时（明确支持三种接口协议）**：模型连接与模型目录统一以枚举字段 `apiProtocol` 指定调用的接口协议：`openai-responses`（OpenAI Responses API，`/responses`）、`openai-chat`（OpenAI Chat Completions 兼容接口，`/chat/completions`）、`anthropic-messages`（Anthropic Messages API，`${baseURL}/messages`）。扩展 `agentModelSchema` 支持引用用户连接（`modelConnectionId`）并附带已解析的 `apiProtocol`，同时保留历史内联 `{provider, model}`（`openai` 旧内联配置默认映射 `openai-responses`）与 `.env` `AGENT_MODELS` 公共模型目录向后兼容（`AGENT_MODELS` 条目可选 `apiProtocol` 与 `baseUrl`）。`modelResolver` 改为接收解析后的连接快照（解密 Key、`baseUrl`、`apiProtocol`）并按已核实的锁定依赖（`ai@7.1.21`、`@ai-sdk/openai@4.0.145`、`@ai-sdk/anthropic@4.0.129`）显式路由：`openai-responses` → `createOpenAI({ apiKey, baseURL }).responses(model)`（已核实命中 `{baseURL}/responses`）；`openai-chat` → `createOpenAI({ apiKey, baseURL }).chat(model)`（已核实命中 `{baseURL}/chat/completions`）；`anthropic-messages` → `createAnthropic({ apiKey, baseURL }).messages(model)`（默认 `baseURL=https://api.anthropic.com/v1` 时命中 `/v1/messages`）。三种返回值均为 AI SDK v4 规范模型可直接供 `streamText` 使用；兼容第三方 OpenAI 端点优先走标准 `openai-chat`，若实测个别供应商 Chat 兼容差异过大需引入官方 `@ai-sdk/openai-compatible`，须用 `bun add` 在 `packages/agent` 固定精确版本并提交 `bun.lock` 后再引入（当前三种协议不新增依赖）。供应商展示类型 `provider` 与 `apiProtocol` 组合规则：Anthropic 连接固定 `anthropic-messages`（`x-api-key` 与 `anthropic-version` 由 SDK 处理）；OpenAI 官方默认 `openai-responses`、可切换 `openai-chat`；OpenAI 兼容连接默认 `openai-chat`（`Authorization: Bearer`），只有用户显式选择才用 `openai-responses`；`baseUrl` 统一去除末尾 `/` 后拼接协议路径，UI 对每个协议给出默认示例 URL。② **存储与加密**：在 M7.6 的 `0011` 迁移中新建 `model_connections` 表（`id, ownerId, provider(openai|anthropic|openai-compatible), apiProtocol(openai-responses|openai-chat|anthropic-messages), label, baseUrl, keyCiphertext, keyIv, keyAuthTag, keyLast4, defaultModel, enabled` 及时间戳）；使用标准库 `node:crypto` 的 `AES-256-GCM`（随机 IV + authTag，不自造算法）加密，主密钥读取自服务端专用环境变量 `MODEL_CREDENTIALS_SECRET`（`.env.example` 仅放占位与 `openssl rand -hex 32` 生成说明，**未配置时拒绝写入连接并返回中文引导错误码，绝不硬编码默认密钥**，文档说明主密钥轮换需重录或迁移密文）；任何 API 响应**永不返回 Key 明文或密文**，只返回 `hasKey` 与掩码 `keyLast4`（界面显示 `••••` 后 4 位）。③ **归属隔离与 SSRF 防护**：用户连接默认仅本人可用，创建/编辑 Bot 绑定 `modelConnectionId` 及 Worker 每次执行 run 解析连接时均强制校验 `connection.ownerId === agent.ownerId`（防盗用他人 Key 产生费用）；`agent_runs.configuration` 快照只记录 `modelConnectionId/provider/model/baseUrl` 与档位，**绝不落 Key 明文**，日志不输出 Key。自定义 `baseUrl` 默认强制 `https://` 并拦截云元数据/链路本地地址（如 `169.254.169.254`）且限制重定向，显式部署开关 `MODEL_ALLOW_PRIVATE_BASE_URL=true`（默认 false）才放行本机/私网 HTTP 端点以支持自托管 Ollama。④ **API 与连接测试**：新增 `GET/POST /api/v1/model-connections`、`PATCH/DELETE /api/v1/model-connections/:id`、连接测试端点（对未保存表单和已存连接均可测，入参带 `apiProtocol`）；测试按所选 `apiProtocol` 走对应接口族的鉴权校验——OpenAI 两种协议优先调 `{baseUrl}/models`（Bearer）验证密钥并顺带拉取可选模型列表，Anthropic 调 `{baseUrl}/models`（`x-api-key` + `anthropic-version`），若目标端点不支持模型列表或需验证具体模型是否可用该协议调用，则按对应协议做一次最小生成探测（`max_tokens=1` 级别）并在按钮旁明确提示「测试会发送一次最小请求」；失败按稳定错误码映射中文文案入 `zhCN`（密钥无效/额度不足、模型不存在、接口地址不可达、地址被安全策略拦截、密钥主密钥未配置等），绝不暴露堆栈或上游 Key。删除/停用连接时提示正在引用它的 Bot 列表；删除后相关 Bot 发起 run 明确失败并展示中文「模型连接已失效」，**不静默换用其他 Key**。⑤ **前端与路由代理**：设置中心新增第 5 个真实可用标签「模型与密钥」（连接列表、`••••` 掩码、添加/编辑弹窗 API Key 密码框留空表示不改、按 `apiProtocol` 选择展示「接口协议」三选一（OpenAI Responses、OpenAI Chat 兼容、Anthropic Messages）并联动预填默认 Base URL 与接口路径说明（`{baseUrl}/responses`、`{baseUrl}/chat/completions`、`{baseUrl}/messages`），「测试并保存」按钮带真实加载状态）；`apps/web/next.config.ts` 同步补齐 `/api/v1/model-connections` rewrite；Bot 创建/编辑模型下拉改为按连接分组的中文可读标签（如「我的 DeepSeek · deepseek-chat」「平台默认 · …」），修掉裸显小写 `openai` 英文原始 ID（供应商品牌显示名走 `zhCN` 字典映射）；无可用模型时展示中文空态 + 「前往模型与密钥设置」按钮直达该标签，真正闭环「指引去配置」；同步 `.env.example`（`AGENT_MODELS` 示例与 `MODEL_CREDENTIALS_SECRET` 占位）、README 与部署文档。
- [x] **MS6-01 独立「智能体」一级导航页与模板秒建**：展示「我的智能体」卡片（MS6-01 先展示现有智能体头像样式、名称、模型中文标签与模板/技能徽标，「私聊 / 拉入群 / 编辑 / 归档」入口；`description` 列职责副标题与原创几何造型头像在 MS6-02 统一接入）与「内置模板」（5 个本地原创中文模板：通用助理、文案润色、代码评审、学习讲解、资料速读摘要）；模板数据结构含 `id`、`version`、`name`、`summary`、`sample`（Markdown 产出预览，创建前展示）、`instructions` 与 1–2 个 `skills`；**同一用户对同一模板未删除的 Bot 幂等只建一个**（记录 `configuration.sourceTemplateId`，重复点击「使用模板」直接打开已有私聊，不重复建分身，允许另起自定义复制版）；创建后 Bot 自动发送一条**服务端预置的中文欢迎引导消息 + 3–4 个快捷任务 chip**（用户点 chip 即作为本人消息发送，确定性渲染、离线可用、不跑隐藏 LLM 回合、零额外 token）；模型未配置时显示中文引导说明与「前往模型与密钥设置」跳转按钮（接 MS6-00，可操作而非空指引）；自定义极简创建默认只露名称与外观，模型、人设和工具权限收进高级折叠区。
- [x] **MS6-02 Bot 资料模型、原创外观与详情面板**：在 MS6-00 已落库的 `0011`（`model_connections` 表）之后新增下一条独立迁移（编号由 `db:generate` 顺延生成，不修改已应用迁移），为 `agents` 增加 `description`（`text`，≤120 字）与 `color`（`text`）列；`configuration` 兼容历史 JSON 字符串双编码扩展可选 `skills`（每项 `{ name, description, body }`，数组即启用清单 ≤3 个、单条正文 ≤2000 字、共享上下文预算截断）；**技能仅作为注入系统提示的结构化操作手册，工具权限仍严格由服务端 `agent_tool_permissions` 决定，技能绝不放大权限**。头像支持：自绘 8 款原创几何小形象 SVG 造型 × 10 个原创低饱和色板（新 Bot 默认按 `pickLeastUsed` 思路分配当前最少使用的造型与颜色组合，避免一排 Bot 撞脸）+ 上传自定义图片头像（复用 RustFS 附件魔数/大小/权限校验）。详情抽屉分三标签：「简介」（造型/颜色/自定义头像、职责、可读模型名、技能卡片、欢迎引导语）、「权限与数据」（已授权工具中文名及开启确认、上下文条数与字节预算、群聊中模型数据发送范围）、「会话偏好」（私聊置顶/免打扰等已持久化入口）；群聊气泡仍统一用中性/淡蓝气泡，只用头像与名字旁小色点识别 Bot 主色，保留统一「智能体」徽标；**M7.6 未做记忆前绝不放「记忆」假标签**。群头像上传与右侧标签改「成员 / 媒体与文件 / 设置」仍按 MS6-05 执行。
- [x] **MS6-03 快速回答 / 智能协作模式档位**：智能体私聊输入框右侧提供「快速回答 / 智能协作」胶囊选择（持久化为本次会话 UI 偏好，每次发送时随请求传递枚举档位）；服务端将「快速回答」限制为 `steps=1, toolCalls=0`，「智能协作」沿用 Agent 默认预算与已授权工具，受 `AGENT_LIMITS` 硬上限封顶，并在 `agent_runs.configuration` 快照中记录档位（不额外引入模型 `thinkingLevel` 维度以保持初期简单）；UI 文案用中文说明差异。
- [x] **MS6-04 正在输入（typing）状态**：WS 支持限流 `typing` 上行与定向广播（仅当前有效成员，服务端校验会话订阅），5 秒超时自动消失；私聊显示「对方正在输入…」，群聊显示「某成员 等 N 人正在输入」；不使用户能伪造他人 typing；提供关闭开关（隐私设置）。
- [x] **MS6-05 群协作深化与共享媒体面板**：自定义群头像上传与展示（2×2 成员首字拼图默认头像已在 M7.5 落地）；右侧详情标签改为「成员 / 媒体与文件 / 设置」：媒体与文件按图片/文件/链接三个子标签分页展示（权限过滤后查询）；群权限设置支持「谁可邀请成员 / 谁可改群资料」（仅真人 owner/admin 可调，智能体角色恒为 member）；补齐共享链接解析卡片前须经过安全限制（不默认抓取任意外链，只做文本 URL 域名展示或经批准的 SSRF 网关）。
- [x] **MS6-06 完整设置中心**：在 MS6-00「模型与密钥」基础上补齐「通知与声音」（桌面通知显式授权、提示音开关、免打扰说明）、「隐私与 AI 数据说明」、「账号安全」（Better Auth 修改密码、查看/注销其他会话）、「语言」（中文默认 + 英文 `en` 语言包切换，`zh-cn` 字典抽公共 key 集合）；工具卡片与 AI 流式气泡视觉精修与失败内嵌重试体验打磨。
- [x] **MS6-07 测试与文档**：模型连接加密往返测试（密文与 IV/authTag 落库、接口任何响应不含完整 Key/密文、掩码后 4 位正确）、无 `MODEL_CREDENTIALS_SECRET` 拒绝写入测试、连接归属 IDOR 测试（B 不能绑定/触发 A 的模型连接）、自定义 `baseUrl` SSRF 拦截测试（元数据地址默认拒绝、私网地址在未开 `MODEL_ALLOW_PRIVATE_BASE_URL` 时拒绝、测试开启后允许）、连接测试各错误码中文映射测试、删除连接后 Bot run 中文明确失败且不静默换 Key 测试、**三种 `apiProtocol` 离线端到端运行测试**（测试内起本地回环 HTTP 桩服务，分别精确断言服务端发出的请求路径命中 `/responses`、`/chat/completions`、`/v1/messages`，鉴权头分别为 Bearer 与 `x-api-key`（含 `anthropic-version`），并用对应协议的真实流式 SSE 事件格式驱动 Bot 完成流式回复；验证 `modelResolver` 三条分支、`apiProtocol` 与 `provider` 组合校验（如 Anthropic 拒绝 `openai-chat`）与 `agent_runs` 快照无 Key 明文，三种协议的连接测试分支亦全部覆盖，不消耗真实外部额度）；档位预算约束测试（`toolCalls=0` 时即使模型请求工具也不执行）、模板幂等测试（同模板重复创建返回同一 Bot/私聊，不同模板互不影响）、模板 `version` 与 `sample` 预览一致性测试、技能提示注入预算截断测试（含超长技能正文截断与技能提及未授权工具时服务端仍拒绝执行）、造型/色板最少使用分配与原创性检查、确定性欢迎语不触发隐藏模型调用验证（发送前 `agent_runs` 计数为 0）、详情页无未实现功能假标签测试、typing 限流与越权隔离测试、群权限与媒体面板可见性测试、双语言文案切换与术语一致性 E2E（含设置页添加模型连接后从空态引导跳转并出现在 Bot 模型下拉中的全链路 UI 用例）、桌面/移动端截图与 README 更新；新增 ADR 记录 BYOK 密钥加密与归属隔离、SSRF 边界、Bot 资料模型、技能与权限解耦、模板幂等及与 Rakazo 参考边界（机制借鉴、资产原创）。

### 验收门槛（M7.6）

- [x] 用户可在设置中心「模型与密钥」按三种接口协议（OpenAI Responses `/responses`、OpenAI Chat 兼容 `/chat/completions`、Anthropic Messages `/messages`）之一自助添加连接、测试通过后加密保存并在 Bot 模型下拉中选中该连接，成功驱动一次流式智能体回复（自动化验证用回环 HTTP 桩服务分别断言三种真实路径、鉴权头与 SSE 流格式全部正确；真实付费供应商在线冒烟仍需维护者单独授权与提供额度）；全流程 API 响应与 `agent_runs` 快照均不含 Key 明文。
- [x] 他人不能读取、绑定或间接消费别人的模型连接（IDOR 测试通过）；非 HTTPS 或云元数据 `baseUrl` 默认被拒绝，Key 掩码、错误码中文提示与连接失效中文报错准确；模型下拉不裸显小写 `openai` 原始 ID。
- [x] 用户可在 3 步内从「智能体」模板创建一个可用智能体并开始私聊（打开模板预览 → 确认创建 → 进入私聊看到预置欢迎引导）；无模型配置时反馈中文且可通过「前往模型与密钥设置」按钮直达可操作页面，不伪造模型可用状态。
- [x] 同一用户对同一模板重复点击创建不会生成第二个未删除 Bot，而是直接打开已有私聊；创建后欢迎语不消耗任何模型调用即可展示并可点击快捷任务开始对话。
- [x] 快速回答档位在服务端强制 `toolCalls=0` 与步数限制，提示词或前端参数都不能绕过预算与工具权限；启用任意技能卡片都不会使 Bot 获得 `agent_tool_permissions` 之外的工具执行能力。
- [x] 详情抽屉只渲染「简介 / 权限与数据 / 会话偏好」三个已真实可用的标签，无记忆或其他未实现功能的占位入口；`0011`（`model_connections`）及 MS6-02 后续 `agents` 新列迁移均可审查、`db:generate` 无漂移，不修改已应用迁移，既有智能体资料无损升级。
- [x] typing 实时显示与自动超时、群权限/共享媒体权限隔离、通知授权与语言切换通过集成与 E2E；全量检查通过。（MS6-04–06 已分别覆盖并通过全量检查。）

### MS6-00 验证记录（2026-12-29）

- **迁移与 schema 一致性**：新增 `0011_m7_6_model_connections.sql`（共 12 条迁移）。已应用到隔离测试库（`127.0.0.1:55433` 的 `flockai_test`）与本地开发库；在测试 PG 容器新建临时空库连续执行两次迁移，确认 `drizzle.__drizzle_migrations` 恰好 12 条记录后删除该临时库；`bun run db:generate` 输出 `No schema changes`。
- **静态、构建与编排配置**：通过 `bun run typecheck`、`bun run lint`（0 警告）、`bun run format:check`（172 个文件）、`bun run build`（含 Server/Worker 自包含 bundle 与 Next standalone）。`compose.prod.yaml` 的 `docker compose config` 语法/插值校验通过。
- **单元测试**：`bun run test` **46 项全部通过（757 个断言）**，含新增的 `model-security.test.ts`（AES-256-GCM 随机 IV 往返与防篡改、错误密钥拒绝、主密钥缺失错误码；元数据 IP 即使开私网开关也拒绝、HTTP 私网默认拒绝与开关放行、userinfo/query 拒绝；三协议 provider 组合校验；`buildProtocolModel` 三映射；`shared` 根入口不含 Node 模块的浏览器包守卫）。
- **集成测试**：真实 PostgreSQL / Redis 加本地回环 HTTP 桩服务下 `bun run test:integration` **55 项全部通过（810 个断言）**，新增 `tests/integration/model-connections.integration.test.ts` 4 项：① CRUD 密文落库不含明文、API 仅回 `••••` 尾号、仅改标签后原 Key 仍可正常测试调用；② 他人修改/删除/绑定连接全部拒绝（404/400）、协议与供应商不匹配 400、元数据地址与无开关私网地址 400、无主密钥 503、错误密钥 `MODEL_KEY_INVALID`、禁用 `/models` 时 Responses 与 Anthropic Messages 探测回退命中正确路径与鉴权头；③ Worker 使用 `createWorkerModelResolver` 对三种 `apiProtocol` 分别走真实流式 SSE 完成回复并落库为 `completed`（断言精确命中 `/responses`、`/chat/completions`、`/v1/messages` 与对应鉴权头，快照不含 Key 明文），跨归属解密拒绝，连接停用后 run 以 `MODEL_CONNECTION_UNAVAILABLE` 失败，连接被启用 Bot 引用时删除返回 409；④ 归档 Bot 后允许删除连接且测试接口对删除 ID 返回 404。全程未调用任何真实外部模型接口。
- **E2E**：Playwright 串行 **10 项全部通过（约 1 分钟）**，新增 `tests/e2e/model-connections.spec.ts`（实测 4.2 秒）覆盖：`/settings?tab=models` 深链打开「模型与密钥」标签、表单协议切换更新预览路径、经 Next rewrite 完成「测试并保存」且界面只显示 `••••8877` 不泄露完整 Key、错误密钥显示中文「接口密钥无效或没有访问权限」且不保存、Bot 模型下拉在「我的模型连接」分组中以 `conn:` 选项选中、Bot 私聊经加密连接驱动本地桩 SSE 流式回复显示到时间轴、删除被引用连接显示中文冲突提示。既有 9 项 E2E（含 `agent.spec` 的 `selectOption("0")` 与 mock 模型）全部无回归。
- **过程中修复并沉淀的规范**：① `node:dns/promises` 最初随 `shared` 根入口被浏览器端 `sdk` 间接引入导致 Turbopack 客户端图报错，已拆分为显式服务端子路径 `@flockai/shared/server-security` 并加单测守卫根入口纯净；② `/settings` 页面树无全局 `QueryClientProvider`，「模型与密钥」面板自带局部 `QueryClientProvider` 隔离。
- **真实 DeepSeek 在线冒烟（2026-12-29，维护者提供 Key 并授权验证，已完成）**：在本地预览（3000/3001 + Worker）走真实链路验证通过——① 连接测试 `/models` 返回 200，DeepSeek 当前实际返回模型为 `deepseek-flash` 与 `deepseek-v4-pro`（旧名 `deepseek-chat` 未在列表中，表单已补测试返回模型候选下拉与不在列表中文提示）；② 连接经 `POST /api/v1/model-connections` 加密落库后界面只回掩码 `••••eca3`；③ 以「文案润色」模板创建绑定该连接（`openai-chat` 协议）的智能体，发送 1 条润色请求，真实 Worker 解密并调用 DeepSeek 返回 `completed`（`attempt=1`，`inputTokens=262`/`outputTokens=227`），润色正文与修改说明成功落库并在私聊展示；④ 检查 server/worker 日志、本地 `.env` 与 Git 跟踪文件，Key 明文出现次数均为 0。OpenAI/Anthropic 官方接口在线冒烟仍未执行。本条提交本身未触发 CI，同一份代码已在后续提交的 CI 上通过（[CI #52499020709](https://github.com/felixhuang1020/FlockAI/actions/runs/52499020709)、[CI #52513512150](https://github.com/felixhuang1020/FlockAI/actions/runs/52513512150)）。设计细节见 [ADR 0008](./docs/adr/0008-model-connections-byok-and-protocols.md)。

### MS6-01 验证记录（2026-12-29）

- **实现范围**：在 `/workspace` 一级「智能体」视图落地完整管理页 `AgentsHubPage`（保留「新建会话 → 智能体私聊」弹窗内原 `AgentPanel` 快捷入口不变）；内置 5 个原创中文模板（`packages/protocol/src/agent-templates.ts`，含 `id`/`version`/`summary`/`sample`/`instructions`/`skills`/`welcomeMessage`/`quickPrompts`），模板预览弹窗用 `SafeMarkdown` 展示 `sample` 并可选名称与模型（含用户 BYOK 连接分组）。
- **事务与幂等**：`createTemplateBot`（`packages/database/src/agent-template-create.ts`）在单事务内锁 `users` 行（`for no key update`）串行化同一用户并发创建；按 `enabled = true` 的 `configuration.sourceTemplateId` 去重，命中已有直接确保私聊存在并返回 `created: false`。新建时不写 `agent_tool_permissions`（默认零工具权限）。欢迎消息通过底层 `appendMessage` 写入（而非真人发送的 `insertMessage`），只分配 `seq` 与写 `message.created` outbox，**绝不创建 `agent_runs`、不触发隐藏模型调用**；`clientMessageId` 为合法 UUID。`applySettings` 编辑资料时保留模板元数据与快捷词，`conversationRows` 投影 `quickPrompts` 下发给私聊 `peer.agent` 供时间轴 chips 使用（无任何数据库表结构变更，`0011` 保持不变）。模板 `version` 与预览不一致返回 `409 TEMPLATE_VERSION_CHANGED`。
- **真实验证结果**（2026-12-29 全量）：
  - `bun run typecheck`、`bun run lint`（0 警告，180 文件）、`bun run format:check`（180 文件）通过；`bun run db:generate` 输出 `No schema changes`；`bun run build` 通过。
  - 单测 `bun run test` **48 项全部通过（869 个断言）**（新增 `tests/unit/bot-templates.test.ts` 校验 5 模板结构与术语、`modelDisplayLabel`/`modelFromSelectValue` 连接与平台映射、无禁用连接误选）。
  - 集成 `bun run test:integration` **58 项全部通过（878 个断言）**（新增 `tests/integration/agent-templates.integration.test.ts` 3 项：5 模板目录结构；单次 + 三路并发重复创建恰好只建 1 个 Bot 与同一会话（其余返回 200 `created: false`）、`agent_runs` 计数为 0、工具权限计数为 0、欢迎消息 `seq="1"` 且正文与模板一致、`quickPrompts` 下发、编辑后 `sourceTemplateId`/`skills` 保留、自定义复制生成独立 Bot、未停用模板 Bot 始终 1 个；版本不一致 409、未知模板 404、他人连接模型 400、本人连接 canonicalize 成功、归档后可重新秒建）。全程无外部模型调用。
  - E2E `bun run test:e2e` **11 项全部通过（1.1 分钟）**，新增 `tests/e2e/agent-templates.spec.ts`（实测 3.9 秒）：一级页与 5 模板展示、未创建前 `预览` 展示 sample、选择用户 BYOK 连接创建后展示预置欢迎语与 4 个快捷任务按钮且 API 查询 `agent-runs` 为 0、点击 chip 以本人身份发送并经加密连接真实收到桩 SSE 流式回复且 chips 自动消失、返回智能体页出现「继续私聊」且该模板 Bot 数为 1、`自定义复制` 生成第二个独立 Bot、`拉入群` 弹窗强制数据告知勾选后群成员列表包含该智能体、模拟空模型目录时「新建智能体」禁用并可通过链接直达 `/settings?tab=models`。既有 10 项 E2E 无回归。
  - **边界说明**：MS6-01 的 Bot 卡片副标题暂用模型标签，`agents.description` 列、自定义 `skills` 预算注入与 8 款原创几何造型头像已于 MS6-02 交付；自定义创建走现有 `POST /agents`（不写入 `sourceTemplateId`，不参与模板去重，符合「允许另起自定义副本」）。

### MS6-02 验证记录（2026-12-29，两路实现合并后全量复核）

- **协作合并**：工作区中先由另一 Codex 会话落地了约 80% 骨架（迁移 `0012_ms6_agent_profiles.sql`、8 造型 `AgentGlyph` 与 10 色板 `agentPalette`、`leastUsedAppearance` 最少使用分配、`boundedPlaybooks` 技能预算提示、自定义头像附件绑定与孤儿保护、气泡色点与基础测试），本会话在其基础上继续补全并复核，未回退其改动。
- **补全交互**：`AgentProfileDrawer` 三个标签全部真实可用：`简介` 展示头像预览并支持内联编辑造型（8 款单选）、配色（10 色色块）、自定义头像上传/移除（复用 RustFS `avatar` 用途魔数与大小校验）、职责简介（≤120 字）与技能增删（最多 3 项，含名称/说明/手册长度上限）；`权限与数据` 提供真实持久化的「确认授权文本统计 / 取消授权」按钮（直接更新 `agent_tool_permissions`），并去掉此前硬编码的 `count: 40` 伪条数，改为真实字节上下文预算及与技能共享同一预算的说明；`会话偏好` 的置顶/免打扰/归档改为乐观更新 + 失败回滚，修复了勾选瞬间回弹的问题。抽屉不含「记忆」假标签。纯造型路径与色板抽到无 JSX 的 `apps/web/src/lib/agent-look.ts` 供单测与组件共用。
- **迁移与静态**：`0012`（共 13 条迁移）已应用到隔离测试库与本地开发库；测试 PG 新建临时库连跑两次迁移确认 13 条 Drizzle 记录后删除临时库；`bun run typecheck`、`lint`（0 警告，188 文件）、`format:check`、`bun run build`、`bun run db:generate`（`No schema changes`）全部通过。
- **单测**：`bun run test` **52 项通过（1020 断言）**。新增 `tests/unit/agent-profile.test.ts`（8 造型路径唯一、10 色板完整合法、`agentProfileCopy` 纯中文禁用词门禁、多技能预算截断最多 3 项无乱码、**执行器实测技能提及 `text_stats` 未授权时 `startTool` 零调用而授权后正常执行**），连同 Codex 的 `boundedPlaybooks` 字节预算断言一并通过。
- **集成**：`bun run test:integration` **62 项通过（952 断言）**。新增 `tests/integration/agent-profiles.integration.test.ts` 3 项（连续 10 次自动分配造型配色对两两不同；工具授权持久化与省略 `skills` 时保留技能、非所有者 404；真实上传 PNG 到 RustFS 绑定后私聊/群成员 DTO 返回头像 URL 与颜色、他人附件绑定拒绝、群成员下载 302 匿名 401），连同 Codex 的 MS6-02 集成用例（超 3 技能 400、外来头像绑定 400、孤儿保护）全部通过。
- **E2E**：`bun run test:e2e` **12 项全部通过（1.2 分钟）**。新增 `tests/e2e/agent-profile.spec.ts`（3.0 秒）覆盖三标签且无「记忆」按钮、抽屉内换造型「晶体」配色「峡湾」改职责加满 3 技能保存、头像上传图片真实加载后移除、工具确认授权/取消实时写库、会话偏好置顶持久化；连同 Codex 在 `agent-templates.spec.ts` 补充的详情抽屉与置顶断言，既有全部用例无回归。
- **未执行**：MS6-02 本轮未新增真实付费模型调用（MS6-00 已做过 DeepSeek 真实链路验证）；本条提交未触发远端 CI，同一份代码已在后续提交的 CI 上通过（[CI #52499020709](https://github.com/felixhuang1020/FlockAI/actions/runs/52499020709)、[CI #52513512150](https://github.com/felixhuang1020/FlockAI/actions/runs/52513512150)）。

### MS6-03 验证记录（2026-12-29）

- **实现链路**：协议 `agentRunModeSchema`（`quick` / `smart`）与 `sendMessageSchema.runMode` 可选入参（沿用 `confirmedTools` 的参数通道进入 `insertMessage` 与 `enqueueAgentRun`，不新增消息表列）；每次 run 在 `agent_runs.configuration` 快照显式写入 `runMode`（缺省 `smart`，重试继承原快照档位）。**服务端三层硬防线**：① 入队时 quick 快照 `allowedTools=[]` 且 `confirmedTools=[]`；② Worker 执行时对 quick 强制 `limits={steps:1, toolCalls:0}` 与 `allowedTools=[]`（模型请求里根本不带工具，且 `steps` 上限为 1），smart 完全使用 Worker 的 `AGENT_LIMITS` 与授权工具；③ 数据库 `store.startTool` 事务内再次检查快照 `runMode === "quick"` 直接拒绝落 `tool_executions`。前端只能传枚举字符串，strict schema 拦截夹带的 `steps`/`toolCalls` 数值（400）。
- **前端偏好与交互**：`chat-state.ts` 按会话持久化到 `localStorage`（`flockai.agentModes`），默认 `smart`（兼容既有行为）；私聊输入框上方提供「快速回答 / 智能协作」胶囊选择（`fieldset` 可访问名「运行模式」、`aria-pressed` 选中态），左侧展示对应中文差异说明，发送时从 store 实时读取当前会话档位随消息 HTTP 请求传给后端；群聊与非智能体私聊不显示该选择器。
- **真实验证结果（2026-12-29 最终代码全量）**：
  - `bun run typecheck`、`bun run lint`（0 警告，190 文件）、`bun run format:check`、`bun run build` 通过；`bun run db:generate` 输出 `No schema changes`（无新增迁移，`0012` 及之前迁移未改动）。
  - 单测 `bun run test` **52 项通过（1027 断言）**。
  - 集成 `bun run test:integration` **65 项通过（983 断言）**，新增 `tests/integration/agent-run-mode.integration.test.ts` 3 项（① quick 快照 `runMode:"quick"` 且 `allowedTools:[]`、模型收到 0 工具、正常回复 `completed` 且模型**恰好只调用 1 次**、`tool_executions=0`；② quick 下模型强行发 `tool-call` 时 `tool_executions` 仍为 0，而同 Bot（已授权 `text_stats`）在 smart 下真实执行 1 次工具、调用模型 2 次并返回正确文本且快照 `runMode:"smart"`；③ 夹带 `steps`/`toolCalls` 数字或非法 `runMode` 均返回 400、Worker `AGENT_LIMITS` 设 `steps=1` 时 smart 最多调模型 1 次、失败的 quick run 经 `retry` 后新 attempt 快照仍为 `quick` 且 `allowedTools=[]`）。
  - E2E `bun run test:e2e` **13 项全部通过（1.3 分钟）**，新增 `tests/e2e/agent-run-mode.spec.ts`（4.4 秒）覆盖胶囊默认选中「智能协作」、切换「快速回答」后中文说明与 `aria-pressed` 更新、`page.reload()` 刷新后偏好仍为 quick（localStorage 值核对）、quick 模式下真实 Worker 发出的 HTTP 请求 `tools` 为空且回复显示、切回「智能协作」后模型请求带上了 Bot 已授权的 `text_stats` 工具，以及数据库两条 run 快照分别为 `quick`/`smart`。既有 12 项 E2E 无回归。

### MS6-04 验证记录（2026-12-29）

- **协议与帧格式**：`socketInputSchema` 新增 `{ type: "typing", conversationId, isTyping }`（strict 对象**不含 actorId/name**，身份完全由服务端连接会话决定，伪造字段直接 `INVALID_FRAME`）；`socketOutputSchema` 新增 `type: "typing"` 帧（携带权威 `actorId`、当前显示名 `name`、`isTyping` 与服务端 `occurredAt`）。
- **服务端授权与限流（`realtime.ts`）**：要求连接当前订阅正是该会话（`active.conversationId === conversationId`）且会话 session 有效，再用一次 `listActiveMembers` 同时验证发送者在当前有效成员内并解析权威显示名、过滤接收者只为订阅了该会话且当前仍在成员列表中的**其他成员**连接（不给本人广播）；每次发出前再复核订阅与成员未变。打字帧使用独立的每连接 **10 次 / 10 秒** 滑动窗口配额，超额静默丢弃且**不计入全局 40 帧/10 秒断连计数**（防刷不断线）；畸形 typing 帧统一回 `INVALID_FRAME`。
- **客户端节流、超时与隐私**：`use-realtime` 处理 typing 下行并在 `chat-state` Zustand 存按会话的瞬态 `typingByConversation`；输入节流 2 秒一次 true、2.5 秒无输入发送 false 停止帧、消息提交或卸载/清空立即发送 false；**每个成员独立 5 秒滑动超时定时器自动清除提示**，收到新打字帧刷新 5 秒计时。收到 `message.created` 时清除对应发送者 typing，但忽略 `createdAt` 早于最近 typing `occurredAt` 的**乱序 outbox 旧消息**（修复测试中抓到的真实乱序误清竞态）。文案：私聊「对方正在输入…」、群聊单人「{name} 正在输入…」、多人「{name} 等 {count} 人正在输入」。设置中心新增真实「隐私」标签（支持 `/settings?tab=privacy` 深链）与「显示与发送正在输入状态」开关（持久化 `localStorage`）：关闭时停止发送自己的 typing 上行并立即清空本地提示，也不再显示收到的他人提示，可随时重新开启恢复。无任何数据库迁移。
- **真实验证结果（2026-12-29 全量）**：
  - `bun run typecheck`、`bun run lint`（0 警告，192 文件）、`bun run format:check`、`bun run build` 全部通过；`bun run db:generate` 输出 `No schema changes`（无新增迁移）。
  - 单测 `bun run test` **52 项通过（1034 断言）**（字典门禁含新增 typing 与隐私文案）。
  - 集成 `bun run test:integration` **68 项通过（1009 断言）**，新增 `tests/integration/typing.integration.test.ts` 3 项真实 WebSocket 用例（订阅成员收到权威身份与名称、发送者自己与非成员收不到；夹带伪造 `actorId` 回 `INVALID_FRAME` 且不广播、未订阅会话目标或非成员伪造被拦截、移出成员后打字不再广播；40 连发打字突发只广播 ≤10 次且 socket 保持 OPEN、ping/pong 正常、对端独立配额不受影响）。
  - E2E `bun run test:e2e` **14 项全部通过（1.6 分钟）**，新增 `tests/e2e/typing-indicator.spec.ts`（16.6 秒）覆盖私聊出现/自身不显示/持续输入保活/停止后自动消失/发送后立即消失、三人两用户输入时「{name} 等 2 人正在输入」精确格式、设置页隐私开关关闭后本地持久化与双向屏蔽以及重新开启后恢复。既有 13 项无回归。

### MS6-05 验证记录（2026-12-29）

- **迁移与 schema 一致性**：新增第 14 条迁移 `0013_ms6_group_collaboration.sql`（0000–0013 共 14 条，未修改任何已应用迁移），为 `conversations` 增加 `avatar_attachment_id`（外键 `attachments.id`）、`invite_policy` 与 `edit_info_policy`（`admins`/`all` check 约束，默认 `admins` 兼容现状）。已应用到隔离测试库（`127.0.0.1:55433` 的 `flockai_test`）与本地开发库；在测试 PG 容器新建临时空库连续执行两次迁移，`drizzle.__drizzle_migrations` 恰为 14 条后删除临时库；`bun run db:generate` 输出 `No schema changes`。
- **实现要点**：
  - 自定义群头像复用 `uploadAttachment(file, undefined, "avatar")` 与 `PATCH /api/v1/conversations/:id` `avatarAttachmentId`（`null` 恢复默认 2×2 拼图）；校验归属上传者、`ready` 状态、`purpose='avatar'` 与图片 MIME；`unboundAvatar()` 同步排除群头像绑定，孤儿清理不会误删已绑定群头像；列表、聊天头部、详情与抽屉均展示自定义图并实时同步（`conversation.updated` outbox → `conversation.changed`）。
  - 群详情改为「成员 / 媒体与文件 / 设置」三标签（默认「成员」保留原有成员角色与邀请交互位置）；Bot 私聊详情仍保持 MS6-02 的「简介 / 权限与数据 / 会话偏好」三标签。
  - 权限规则：策略本身仅真人 `owner/admin` 可改；群资料（名称/公告/头像）在 `editInfoPolicy='all'` 时普通真人成员也可改；`invitePolicy='all'` 时普通真人成员可邀请已接受好友（仍校验好友关系）；服务端 `actors.type='human'` 与 `changeGroupMember` 双重保证智能体角色恒为 `member`、不能被设为管理员。
  - 新增 `GET /api/v1/conversations/:id/shared?kind=image|file|link&limit&cursor`（复用既有 `/conversations/:id/:path+` rewrite）：SQL 内连接当前有效成员与 `seq > visible_after_seq` 边界、排除撤回消息与非 `ready` 附件；图片/文件用 `(seq, attachmentId)` 元组游标不漏多附件跨页项，链接按源消息批次游标整批展开。链接解析采用纯函数 `extractSafeLinks`（`@flockai/shared`），仅 http/https、剥离凭据与 fragment、处理中日韩标点边界，**零外部抓取请求**，UI 展示 URL/域名/来源上下文并以 `target="_blank" rel="noopener noreferrer"` 打开。设计细节见 [ADR 0009](./docs/adr/0009-group-collaboration-permissions-and-shared-media.md)。
- **真实验证结果（2026-12-29 全量）**：
  - `bun run typecheck`、`bun run lint`（0 警告，201 文件）、`bun run format:check`、`bun run build` 全部通过；`bun run db:generate` 输出 `No schema changes`。
  - 单测 `bun run test` **55 项通过（1085 断言）**，新增 `tests/unit/group-collab.test.ts` 3 项（URL 凭据剥离/CJK 标点紧邻截断/防吞汉字、危险协议拦截/去重/条数上限、更新与游标 schema 严格校验；同时字典英文白名单与硬编码中文扫描覆盖全部新增 `groupPanel`/`groupMedia` 词条）。
  - 集成 `bun run test:integration` **71 项通过（1098 断言）**，新增 `tests/integration/group-collab.integration.test.ts` 3 项（① 默认 `admins` 下成员改资料/邀请被拒 403 → 开启 `all` 后成员可改名写公告邀请好友但仍不能改策略、Agent 角色设 admin 403 恒为 member、非成员访问 `/shared` 404；② 群头像真实上传绑定后列表与详情可见、成员可 302 下载而匿名 401、孤儿清理排除已绑定群头像、成员越权重置 403、绑他人上传头像 400 `ATTACHMENT_NOT_USABLE`、恢复默认后回到孤儿候选；③ 图片/文件分类分离、媒体 `limit=1` 游标翻页无重无漏、链接域名与凭据剥离（含元数据 IP 字符串仅解析零抓取）、链接分页无重复、撤回图片即刻从共享消失、后入群成员 `visibleAfterSeq` 前内容为空且入群后新内容可见、被移除成员访问 `/shared` 404）。
  - E2E `bun run test:e2e` **15 项全部通过（2.0 分钟）**，新增 `tests/e2e/group-collab.spec.ts`（5.9 秒）覆盖双用户群聊「成员 / 媒体与文件 / 设置」三标签切换、图片缩略图打开灯箱与 Escape 关闭、文件下载链接、链接域名卡 `target`/`rel` 安全属性、上传自定义群头像后详情与列表 `<img>` 同步显示、群主切换两组权限 radio 为「所有成员」后普通成员端显示上传与资料编辑控件但无权限 radio、普通成员改群公告经 API 确认落库、群主切回 `admins` 并恢复默认拼图头像。既有 14 项（含 `group.spec.ts` 成员管理、`agent-profile.spec.ts` Bot 详情三标签）全部无回归。设计见 [ADR 0009](./docs/adr/0009-group-collaboration-permissions-and-shared-media.md)。

### MS6-06 验证记录（2026-12-29）

- **设置中心新增真实标签与分区**（无新增数据库迁移，`db:generate` 输出 `No schema changes`）：
  - 「通知与声音」（支持 `/settings?tab=notifications`）：浏览器桌面通知权限状态实时展示（允许/未请求/被拒绝/不支持），开启按钮只在用户点击时调用 `Notification.requestPermission()`，浏览器权限与 `localStorage` 应用层开关 `flockai.desktopNotifications` 双层控制；「发送测试通知」在权限授予时真实调用 `new Notification(...)`。提示音开关 `flockai.soundEnabled` 持久化并附「试听提示音」按钮，提示音由 Web Audio 振荡器原创合成双音和弦（零外部音频资源、零新增依赖）。免打扰说明对应真实会话级 `muted` 状态：收到新消息时经 `evaluateIncomingAlert` 判断（本人发送、免打扰会话、窗口可见且正停留在该会话均不提示），命中时在窗口隐藏或非当前会话时触发桌面通知与提示音（`use-realtime.ts` 的 `message.created` 分支接入）。
  - 「隐私」标签保留原 typing 开关（`typing-indicator` E2E 兼容），并新增「隐私与智能体数据说明」（ROADMAP 标题中的「AI 数据说明」按全站术语表用「智能体」表述）：明确未启用端到端加密、智能体可见上下文边界、私有附件权限下载与模型密钥/本地偏好边界。
  - 「账号安全」（`/settings?tab=security`）：修改密码与登录会话管理。服务端在 `identity-routes.ts` 新增 `/api/v1/me/security/password`、`/me/security/sessions`、`/me/security/sessions/:sessionId/revoke`、`/me/security/sessions/revoke-others` 四个接口：内部调用 Better Auth `auth.handler`（Origin 与限流沿用 `readAuthConfig` 约束），**绝不转发 Better Auth 含 session token 的 JSON 响应**，改密成功仅回 `{ ok: true }` 并转发新的 `Set-Cookie`；会话列表在服务端把每个 `token` 剥离成 `{ id, current, clientKind, browserKey, osKey, createdAt, expiresAt }` 脱敏摘要（UA 解析用纯函数 `describeUserAgent`）。按 `id` 注销时先从当前用户自己的 `list-sessions` 里匹配归属（非本人会话返回 404 `SESSION_NOT_FOUND` 防 IDOR），注销成功调用既有 `realtime.revokeSession` 立即断开对应实时连接。错误码映射为 `INVALID_PASSWORD`（当前密码错误）/`INVALID_INPUT`/`RATE_LIMITED`/`SESSION_NOT_FOUND` 中文字典文案。账号安全 API 复用既有 `/api/v1/me/:path+` Next rewrite。
  - 「语言」（`/settings?tab=language`）：字典源数据拆至 `zh-cn-data.ts` 导出公共类型 `LocaleDictionary`/`AgentProfileCopy`，英文包 `en.ts` 严格满足该类型（约 700 个叶子字符串全部键对齐）；`zh-cn.ts` 保留原导入路径并导出渲染期解析当前字典的 `zhCN`/`agentProfileCopy` Proxy，模块级快照全部改为渲染期函数/局部数组，外层壳 `SettingsCenter`/`Workspace`/`AppRail` 用 `useLocale()` 订阅重渲染。切换后 `<html lang>` 同步、持久化 `localStorage` 并在刷新/跨标签恢复。持久化恢复只在页面级客户端组件的 `useHydrateLocale()` 内执行（避开流式页面段水合期）；`runtime.ts` 不导入 React Hooks，确保服务端组件经 `zh-cn.ts` 引用时 RSC 编译安全。语言原生名称「简体中文 / English」用常量展示（不混入 `zhCN` 英文白名单门禁）。
  - **工具卡片与流式气泡打磨**（`agent-runs.tsx` + `globals.css`）：AI 运行气泡统一为 WhatsApp 气泡圆角（12px/4px）与微投影、弹簧入场；状态胶囊按运行中/已完成/失败/取消区分色调与状态点；流式输出下方加闪烁光标 `.stream-caret`（支持减弱动画降级），无输出时显示三点跳动装饰（不影响精确文本匹配）；工具摘要胶囊带状态色点与完成勾选图标，保留 `文本统计 · 完成` 精确拼接文本与 `aria-label`；失败态渲染醒目的内嵌错误横幅，「重试生成」按钮直接内嵌在失败横幅中（可访问名称不变，重试请求本身失败另有中文提示）。

- **真实验证结果（2026-12-29 最终全量）**：
  - `bun run typecheck`、`bun run lint`（0 警告）、`bun run format:check`、`bun run build` 全部通过；`bun run db:generate` 输出 `No schema changes`。
  - 单测 `bun run test` **59 项全部通过（4191 断言）**，新增 `tests/unit/ms6-06.test.ts`（中英文 key 集合/数组长度/占位符逐一相等、英文包零中文、Proxy 动态切换与错误映射切换、UA 分类解析、通知/提示音决策全分支）。
  - 集成 `bun run test:integration` **74 项全部通过（1142 断言，多次复跑均全通过）**，新增 `tests/integration/account-security.integration.test.ts` 3 项（① 会话列表序列化不含数据库中任何真实 token 字段且仅标记一个当前设备、跨用户按 ID 注销返回 404 且受害者会话不受影响、跨 Origin 注销 403、注销目标会话后其 cookie 立即 401 而当前会话仍 200；② 错误当前密码 400 `INVALID_PASSWORD`、过短新密码 400、正确改密 `revokeOtherSessions` 后旧会话 cookie 401 新 `Set-Cookie` 200 且旧密码登录 401 新密码登录 200、响应 JSON 无 token；③ `revoke-others` 只保留当前会话其余全部 401）。测试中发现 Better Auth `memory` 限流为模块级单例 Map 被同进程多个测试实例共享导致全量时 429，给 `createAuth` 增加可选第 5 参数 `extraCustomRules`（生产默认参数不变、限流策略不变），仅测试实例放大限额保证可重复运行。
  - E2E `bun run test:e2e` **16 项全部通过（2.0 分钟）**，新增 `tests/e2e/settings-ms606.spec.ts`（8.0 秒）覆盖通知权限授予态开关持久化与测试通知真实构造调用、提示音开关与试听无报错、隐私数据说明展示、双浏览器会话下当前密码错误提示与改密后其他设备会话立即失效/新密码新浏览器可登录、中文→英文即时切换（标签页保持 `Language` 不跳走、导航与列表筛选变英文、刷新持久化、再切回中文）且全程 `pageerror` 为 0（包括 0 水合错误）。既有 15 项（含流式/取消/重试/工具摘要、群权限媒体面板、typing 隐私开关）全部无回归。无头 Chromium 默认 `Notification.permission` 为 `denied`，E2E 通过 `addInitScript` 注入受控 `Notification` 桩精确验证 UI 逻辑。

### MS6-07 验证记录与 M7.6 测试覆盖矩阵（2026-12-29）

- **范围结论**：MS6-07 属于跨子项测试与文档收尾，无新增数据库迁移、无协议破坏性变更。审计过程中补齐了少量真实缺口（错误码专属映射、跨模板独立性、密文/IV 跨响应泄露比对、删除连接陷阱平台回落防护、三协议连接测试探测矩阵、双语言术语一致性与引导→配置→下拉→回复全链路 E2E），并修复了审计中抓到的真实前端导航 bug（从「设置」页点击左侧导航「智能体」/「联系人」会被 `Workspace` 挂载恢复副作用把 `view` 重置回 `chat` 而落到会话页；已改为仅默认 `view === 'chat'` 挂载时走 `select(saved)` 恢复逻辑，其他预先选定视图只恢复 `selected` 不改 `view`）。
- **本轮补测中顺手修复的字典缺口**：`models.errors` 原 14 键漏了 `RATE_LIMITED`（限流时会退化为通用错误提示），已在 `zh-cn-data.ts` 与 `en.ts` 同步补入专属中英文词条并纳入 15 个客户端可见模型连接错误码全量映射测试。

#### 1. MS6-07 逐项测试覆盖矩阵

| MS6-07 要求项                                                                                                                                                   | 覆盖位置（全部为离线 mock / 本机回环 HTTP 桩，不消耗真实外部模型额度）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AES-GCM 密文与 IV/authTag 落库、随机 IV、API 不含 Key 明文/密文/IV/authTag、掩码后 4 位                                                                         | 单测 `tests/unit/model-security.test.ts`（往返/错密钥/篡改）；集成 `tests/integration/model-connections.integration.test.ts` 用例 1；**本轮新增** `tests/integration/m7-6-closure.integration.test.ts` 用例 1（两连接同 Key 落库 IV 与密文互不相同、POST/PATCH/GET列表/test 响应文本逐一比对不含明文与 6 项密文参数）                                                                                                                                                                                                                                                                             |
| 无 `MODEL_CREDENTIALS_SECRET` 拒绝写入且零落库                                                                                                                  | 集成 `model-connections.integration.test.ts` 用例 2（503 `MODEL_CREDENTIALS_SECRET_MISSING`）+ **本轮新增** `m7-6-closure.integration.test.ts` 用例 2（断言失败前后 `model_connections` 行数不变）                                                                                                                                                                                                                                                                                                                                                                                                |
| 连接归属 IDOR（B 不能读改删/绑定/触发 A 的连接）                                                                                                                | 集成 `model-connections.integration.test.ts` 用例 2（B PATCH/DELETE/Bot 绑定/目录不可见）与用例 3（跨归属解密拒绝、Worker 归属隔离）                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `baseUrl` SSRF：元数据默认拒绝、私网无开关拒绝、开关开启允许                                                                                                    | 单测 `model-security.test.ts`（元数据 IP 开私网开关也拒绝、HTTP 私网开关切换）；集成 `model-connections.integration.test.ts` 用例 2（`app` 开开关 / `appStrict` 关开关）+ **本轮新增** `m7-6-closure.integration.test.ts` 用例 2（开启私网开关时云元数据仍 400 `MODEL_BASE_URL_FORBIDDEN`）                                                                                                                                                                                                                                                                                                       |
| 连接测试各错误码中文映射                                                                                                                                        | **本轮新增** 单测 `tests/unit/ms6-07-audit.test.ts`（15 个客户端可见模型连接码在中文与英文 locale 下均映射到专属非通用文案、未知码安全回退）+ `m7-6-closure.integration.test.ts` 用例 2（真实 `/test` 返回 401/403→`MODEL_KEY_INVALID`、429→`MODEL_QUOTA_EXCEEDED`、404+404→`MODEL_NOT_FOUND`、5xx→`MODEL_TEST_FAILED`、关闭端口网络不可达→`MODEL_ENDPOINT_UNREACHABLE`、元数据→`MODEL_BASE_URL_FORBIDDEN` 全部接入 `modelConnectionErrorMessage` 断言专属中文）                                                                                                                                  |
| 删除连接后 Bot run 中文明确失败且不静默换 Key                                                                                                                   | 既有覆盖停用连接失败 `model-connections.integration.test.ts` 用例 3 与删除引用保护用例 4；**本轮新增** `m7-6-closure.integration.test.ts` 用例 3（SQL 删除已绑定连接后提交 run：Worker 失败 `MODEL_CONNECTION_UNAVAILABLE`、对应 UI 字典 `zhCNData.runs.modelConnectionUnavailable` 为纯中文「模型连接已失效或密钥不可用」，且配置了同 provider+model 的陷阱平台 HTTP 服务器收到 **0** 次请求，证明绝不回落平台 Key）                                                                                                                                                                             |
| 三种 `apiProtocol` 离线端到端运行（`/responses`、`/chat/completions`、`/v1/messages` 路径、Bearer 与 `x-api-key`+`anthropic-version`、真实 SSE 流、快照无 Key） | 集成 `model-connections.integration.test.ts` 用例 3（三协议真实流式 SSE 完成 `completed`、精确路径与鉴权头、快照不含 Key 明文）+ E2E `tests/e2e/model-connections.spec.ts`（UI 配置连接驱动真实 Worker 流式回复）                                                                                                                                                                                                                                                                                                                                                                                 |
| `modelResolver` 三分支与 `apiProtocol`/`provider` 组合校验                                                                                                      | 单测 `model-security.test.ts`（`buildProtocolModel` 三映射、组合校验）+ **本轮新增** `ms6-07-audit.test.ts` 用例 2（`protocolAllowedForProvider` 全矩阵与 `modelConnectionInputSchema` 拒绝 Anthropic 配 `openai-chat`）                                                                                                                                                                                                                                                                                                                                                                          |
| 三种协议连接测试分支全（`/models` 鉴权头与 404 回退探测路径）                                                                                                   | 既有 `model-connections.integration.test.ts` 用例 2 覆盖 Responses/Anthropic 探测与 401；**本轮新增** `m7-6-closure.integration.test.ts` 用例 2 一次闭环覆盖三协议 `/models` 成功分支（Bearer 与 `x-api-key`+`anthropic-version: 2023-06-01` 精确头断言）与 `/models` 404 回退探测（精确命中 `/v1/responses`、`/v1/chat/completions`、`/v1/messages` 与各自鉴权头）                                                                                                                                                                                                                               |
| 档位预算（`toolCalls=0` 模型强发工具也不执行、禁注入数值预算）                                                                                                  | 集成 `tests/integration/agent-run-mode.integration.test.ts` 3 项（含模型强行发 `tool-call` 时 `tool_executions=0` 而 smart 正常执行授权工具）；E2E `tests/e2e/agent-run-mode.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                             |
| 模板幂等、不同模板互不影响、欢迎语零隐藏 run                                                                                                                    | 集成 `tests/integration/agent-templates.integration.test.ts`（并发同模板幂等、欢迎语 0 run）+ **本轮新增** `m7-6-closure.integration.test.ts` 用例 4（同用户 T1/T2 各建一个不同 Bot/私聊、再点 T1 返回 `created:false` 与 T1 原 Bot/私聊、三操作用户 `agent_runs` 计数为 0、两私聊各只有 1 条对应模板预置欢迎消息）                                                                                                                                                                                                                                                                               |
| 模板 `version` 与 `sample` 预览一致性                                                                                                                           | 单测 `tests/unit/bot-templates.test.ts` + **本轮新增** `ms6-07-audit.test.ts` 用例 3 与 `m7-6-closure.integration.test.ts` 用例 4（`GET /agent-templates` 下发每项 `version`/`sample` 与协议源 `botTemplates` 严格相等，且 `sample` 非空、不等于 `instructions` 或 `welcomeMessage`）                                                                                                                                                                                                                                                                                                             |
| 技能预算截断与技能提及未授权工具仍拒绝执行                                                                                                                      | 单测 `tests/unit/agent-profile.test.ts`（`boundedPlaybooks` 字节截断、`skill playbooks cannot authorize tools` 未授权工具不执行）；集成 `group-agent.integration.test.ts` `startTool` 拒绝测试                                                                                                                                                                                                                                                                                                                                                                                                    |
| 造型/色板最少使用分配与原创性                                                                                                                                   | 单测 `agent-profile.test.ts`（8 造型 10 色唯一性与原创文案门禁）+ 集成 `agent-profiles.integration.test.ts`（自动创建 10 个组合互不重复）                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 详情页无未实现功能假标签（无记忆标签）                                                                                                                          | E2E `tests/e2e/agent-profile.spec.ts`（严格断言只有 简介/权限与数据/会话偏好 三标签且无「记忆」）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| typing 限流与越权隔离                                                                                                                                           | 集成 `tests/integration/typing.integration.test.ts` 3 项真实 WS 用例 + E2E `tests/e2e/typing-indicator.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 群权限与媒体面板可见性                                                                                                                                          | 集成 `tests/integration/group-collab.integration.test.ts` 3 项 + E2E `tests/e2e/group-collab.spec.ts`（含后入群 `visibleAfterSeq` 边界、撤回排除、被移除成员 404、跨用户策略联动）                                                                                                                                                                                                                                                                                                                                                                                                                |
| 双语言文案切换与术语一致性 E2E + 空模型引导→设置加连接→Bot 下拉全链路 E2E                                                                                       | 既有 `tests/e2e/settings-ms606.spec.ts`（基础切换与持久化）+ **本轮新增** `tests/e2e/m7-6-closure.spec.ts` 2 项：① 英文下导航 `Chats/Contacts/Bots` 与智能体页 `My bots/Built-in templates` 无中文混排残留、切回中文后无英文按钮残留且 `localStorage` 为 `zh-CN`、0 `pageerror`；② 从模板页模拟空模型目录 → 点「前往模型与密钥设置」真实跳转 `/settings?tab=models` → UI 填表「测试并保存」真实连接（掩码显示且不含明文）→ Bot 新建弹窗模型下拉选中 `conn:` 连接（标签为「连接名 · 模型名」）→ 私聊发送经真实 Worker 流式回复显示「全链路连接回复成功」、`agent_runs` 快照不含 Key 明文与密文字段 |
| 桌面/移动端实拍截图与 README 更新                                                                                                                               | **本轮新增** 实拍图 `docs/images/m7-6-workspace-light.jpg`、`m7-6-workspace-dark.jpg`、`m7-6-agents-hub.jpg`、`m7-6-mobile.jpg`（390×844 实测 `scrollWidth - innerWidth = 0` 无横向溢出）并在 `README.md` 替换展示 M7.6 新版视觉截图                                                                                                                                                                                                                                                                                                                                                              |

#### 2. ADR 与文档产出

- **ADR 交叉落点**：
  - BYOK 密钥加密与归属隔离、三种接口协议路由、`baseUrl` SSRF 边界 → [ADR 0008](./docs/adr/0008-model-connections-byok-and-protocols.md)（MS6-00 已建并在 ADR 0010 第 5 节交叉汇总关键约束）。
  - 群权限策略与共享媒体/零抓取链接安全边界 → [ADR 0009](./docs/adr/0009-group-collaboration-permissions-and-shared-media.md)（MS6-05 已建）。
  - Bot 资料模型、技能与 `agent_tool_permissions` 解耦、模板 `version`/`sample` 与幂等事务、确定性欢迎语、档位三层防线与 typing 瞬态规则、与 Rakazo 机制借鉴/资产原创边界与明确排除清单 → **本轮新增** [ADR 0010](./docs/adr/0010-bot-profiles-skills-templates-and-rakazo-boundary.md)。
- `AGENTS.md` §1.2 与 `README.md` 同步 M7.6 本地闭环状态、测试计数与最新截图。

#### 3. 本轮最终全量真实验证（2026-12-29，无真实付费模型调用）

- `bun run typecheck`、`bun run lint`（0 警告，217 文件）、`bun run format:check`（217 文件）、`bun run build` 全部通过；`bun run db:generate` 输出 `No schema changes`。
- 单测 `bun run test` **63 项全部通过（4353 断言）**（较 MS6-06 增加 `ms6-07-audit.test.ts` 4 项，同时 `zh-cn` 英文白名单/零硬编码中文测试自动扫描新增词条）。
- 集成 `bun run test:integration` **78 项全部通过（1287 断言）**（新增 `m7-6-closure.integration.test.ts` 4 项）。注：首次单独运行调试时 `/models` 5xx + 探测 5xx 按 `connection-test.ts` 既有 `classifyStatus` 规则映射为 `MODEL_TEST_FAILED`（端点可达但返回错误），网络拒绝连接才映射 `MODEL_ENDPOINT_UNREACHABLE`，测试矩阵已按真实分类规则同时覆盖两类码。
- E2E `bun run test:e2e` **18 项全部通过（2.2 分钟）**（新增 `tests/e2e/m7-6-closure.spec.ts` 2 项，既有 16 项全部通过，验证 `Workspace` 导航修复零回归）。
- 迁移状态：M7.6 全部迁移为 `0011`（`model_connections`）、`0012`（`agents` 资料列）与 `0013`（群头像与群权限策略，MS6-05），共 14 条迁移均已应用到开发库与隔离测试库，未修改任何已应用迁移。
- **未执行项与边界说明**：本条提交未触发 GitHub CI（提交时尚未推送），同一份代码已在后续提交的 CI 上通过（[CI #52499020709](https://github.com/felixhuang1020/FlockAI/actions/runs/52499020709)、[CI #52513512150](https://github.com/felixhuang1020/FlockAI/actions/runs/52513512150)）；OpenAI/Anthropic 官方在线冒烟未执行（此前已完成维护者授权的一次 DeepSeek `openai-chat` 真实在线冒烟）；正式 `LICENSE` 仍未添加，`v0.4.1` 发布仍待维护者视觉评审、许可证决定与明确发布批准。

## 14. M7.7 — 主智能体（管家）与对话式提案建 Bot（目标 v0.4.2）

**目标：** 每个真人用户首次进入时都有一个专属主智能体「小福」（名称可改），通过自然语言对话帮用户把模糊需求整理成明确的新智能体配置提案，用户一键确认即创建出平级、独立的 Bot 并开始对话；无模型配置时也有确定性模板引导。目标版本 v0.4.2（依赖 M7.6 的 `agents.description`/`color`、原创造型头像、内置模板与工具白名单体系；许可证与发布仍需维护者审批）。

> **参考边界与安全红线（2026-12-29 维护者确认排期）**：机制参考 Rakazo（Apache-2.0）的 `first-bot.ts`（按用户幂等生成默认 Bot、删除后不自动复活）、`spawn_bot`（新 Bot 归人类用户所有、来源 `parentBotId` 仅作溯源不授权管理权限、列表内平级）与 `focus` 选择卡。**与 Rakazo 的关键差异**：FlockAI 不让模型通过 `spawn_bot` 直接落库创建 Bot 并立刻后台跑任务，而是采用「`propose_agent` 只产提案 → 用户确认后走人类创建事务」的两段式；提案卡挂载复用 run 摘要与工具卡片位置，**不修改核心 `messages.parts` 结构**。继续排除多 Agent 自主循环、定时任务/Webhook、语音、沙箱任意 shell；Bot 长期记忆便签与「修改已有人设」确认卡仍留 M8，不在 M7.7 提前实现。

### 任务

- [x] **MS7-01 主智能体身份、迁移与幂等懒创建**：新增一条紧接 M7.6 之后编号的 Drizzle 迁移，为 `agents` 增加 `is_primary boolean not null default false`（部分唯一索引 `(owner_id) WHERE is_primary`，**不按 `enabled` 过滤**，数据库层保证每个用户终身最多一条主 Bot 记录）与 `created_by_agent_id uuid null`（外键指向 `agents.id`，删除来源时 `onDelete: set null`，仅作资料页「由小福协助创建」展示，不授予任何管理权限）。新增 `POST /api/v1/agents/primary/ensure`：事务内锁当前用户行后查询主 Bot 记录，已存在（含已停用 `enabled=false`）原样返回绝不新建；不存在才创建默认名「小福」（可改）、默认主 Bot 形象色板与预置欢迎引导的普通 `agents` + `actors` 行并标记 `is_primary=true`，同时仅为该用户写入一次会话 `pinnedAt` 偏好（之后用户取消置顶不再强行改回）。首次进入工作区前端自动调用一次 `ensure`；主 Bot 停用后只显示「重新启用主智能体」按钮，不自动复活。主 Bot 系统提示由**服务端固定拼接一段管家边界说明**（澄清需求、优先推荐内置模板、不编造工具、不代替用户发消息）+ 用户自定义补充段。
- [x] **MS7-02 主 Bot 私聊专属 `propose_agent` 工具与提案表**：新增 `agent_proposals` 表（`id`、`ownerId`、`sourceRunId`、`sourceMessageId`、`payload jsonb`、`status`（`pending`/`accepted`/`dismissed`/`expired`）、`createdAgentId` 可空、24 小时过期时间、幂等唯一键 `(sourceRunId, proposalHash)` 等）。`propose_agent` 工具参数经严格 Zod 校验：`name` ≤20 字、`description` ≤120 字、`instructions` ≤2000 字、`model`（或 `modelConnectionId` + 模型名）必须属于服务端 `AGENT_MODELS` 已配置公共目录或当前用户本人已启用的 `model_connections`（提案保存解析后的 `modelConnectionId` 与 `apiProtocol`），`templateId` 可关联内置模板、`toolNames` 必须全部属于服务端 `agentToolPermissions` 白名单（初期仅文本统计，拒绝编造工具名）、`starterPrompt` 首条任务建议 ≤500 字。**工具执行只写入 `agent_proposals`（状态 `pending`），绝不写 `agents`/`actors`/`agent_tool_permissions` 表，也不触发任何新 run**。工具装配在 Worker/服务端硬控制：仅当 Bot 为 `is_primary=true` 且会话为该主 Bot 与其拥有者的一对一私聊时才注入工具列表；群聊、其他成员的私聊、非主 Bot 一律不注入，提示词要求也拿不到。
- [x] **MS7-03 提案确认、调整、忽略与新 Bot 首任务草稿**：新增 `POST /api/v1/agent-proposals/:id/accept`（事务内校验提案属于当前认证用户且 `ownerId` 匹配、状态 `pending` 且未过期；重新校验模型候选（管理员 `AGENT_MODELS` 公共目录或归属当前用户的已启用 `model_connections`，提案带 `modelConnectionId` 时随提案一并校验 `connection.ownerId === ownerId` 并保留其 `apiProtocol`）与 `toolNames` 服务端白名单；原子将提案条件更新为 `accepted` 防并发重复创建；直接复用现有 `createAgentDirectory.create` 的人类创建事务与每用户 100 个配额行锁建立普通平级 Bot，写入 `createdByAgentId` 为提案来源主 Bot）与 `POST .../dismiss`。前端扩展 run 摘要查询返回 `proposals`（含提案状态与创建后 Bot 名），在主 Bot 回复消息下方沿用 `AgentToolSummary` 式挂载渲染原创 `AgentProposalCard`：展示自动分配的原创几何造型与色板头像预览、名称、一句话职责、模型中文标签、人设摘要（可展开）、基于模板标识与「拟开启工具」勾选清单（默认仅安全只读项，未授权工具不可选）。提供三个真实可用按钮：「确认创建」（一键按默认提案创建）、「调整后再建」（带入现有创建/编辑表单由用户修改后走原创建流程并关闭提案）、「忽略」（调 `dismiss` 持久化状态，刷新后不再显示为可操作）。`accepted` 卡片展示「已创建 · 去私聊」并幂等打开新 Bot 私聊；创建成功后把提案 `starterPrompt` 写入**新 Bot 私聊的本地输入框草稿**（`drafts[conversationId]`），由用户点击「发送」才真正发起 run，绝不后台自动消耗模型调用。
- [x] **MS7-04 无模型确定性降级、测试与文档**：服务端 `AGENT_MODELS` 无可用模型时，主 Bot 私聊展示确定性中文欢迎卡（说明尚未配置模型、指引管理员查看模型配置说明）+ 内置模板推荐按钮 + 「手动创建智能体」入口，用户不依赖 LLM 也能经模板一键创建 Bot；主 Bot 私聊输入框在无模型时沿用现有中文禁用提示。补齐测试：每用户主 Bot 终身唯一与停用不复活、`ensure` 并发多请求幂等返回同一记录、首次自动置顶仅一次、普通 Bot/群聊/非本人私聊均不装配 `propose_agent`、非提案 `ownerId` 读取或确认返回 403/404、过期/忽略后确认拒绝、`model`/`toolNames` 非白名单参数拒绝、并发/重复 `accept` 只创建一个新 Bot、确认创建后新 Bot `starterPrompt` 只进草稿且未发送前 `agent_runs` 无新增记录、无模型降级路径 E2E、主 Bot 改名/自定义头像与普通 Bot 无差异；新增 ADR 记录主 Bot 平级身份、两段式提案创建与工具白名单隔离边界，更新 README。

### 验收门槛（M7.7）

- [x] 用户首次进入工作区自动拥有一个主智能体私聊入口（默认名「小福」，可改名换头像），数据库中每用户 `is_primary=true` 记录最多一条；停用后再次进入不自动新建或自动置顶，可手动重新启用。（MS7-01 已完成并全量验证。）
- [x] 在主 Bot 本人私聊中表达「帮我建一个……」意图后，回复下方出现真实的 `AgentProposalCard`；点击「确认创建」一次即生成归本人所有的平级 Bot 并自动打开私聊、预填首条任务草稿；未点发送前数据库无新 Bot 的 `agent_runs`。（MS7-03 已完成并全量验证。）
- [x] `propose_agent` 在群聊、其他用户私聊、非主 Bot 会话中完全不可用（集成测试证明工具不在 run 允许工具列表且伪造调用被拒绝）；非提案所有者读取/确认/忽略一律拒绝；重复或并发确认只产生一个新 Bot。（MS7-02 覆盖工具隔离，MS7-03 覆盖非所有者 404 与 12 路并发只建一个。）
- [x] 提案中的模型和工具字段不能绕过 `AGENT_MODELS` 与 `agent_tool_permissions` 白名单；创建出的 Bot 在 `agents` 中只是普通成员（`is_primary=false`），主 Bot 对其无修改/删除/调度特权。（`model`/`toolNames` 白名单由 MS7-02 覆盖；MS7-03 确认接口在创建时重验模型归属与工具白名单并落 `is_primary=false`、`created_by_agent_id` 仅溯源。）
- [x] 未配置模型时主 Bot 私聊提供中文可操作模板引导与手动创建入口且可真实建 Bot；全量静态检查、单测、集成、E2E 与构建通过，文档与 ADR 同步。（MS7-04 已完成并全量验证，汇总 ADR 见 [ADR 0013](./docs/adr/0013-m7-7-primary-bot-and-proposal-summary.md)。）

### MS7-01 验证记录（2026-12-29）

- **迁移与数据库约束**：新增第 15 条迁移 `0014_ms7_1_primary_bot.sql`（0000–0014 共 15 条，未改动任何已应用迁移），`agents` 增加 `is_primary boolean not null default false`、`created_by_agent_id uuid`（自引用外键 `ON DELETE SET NULL`，集成测试经 `pg_constraint.confdeltype='n'` 核验）与部分唯一索引 `agents_primary_owner_idx ON (owner_id) WHERE is_primary = true`（**不按 `enabled` 过滤**，集成测试直接 SQL 尝试插入第二条主 Bot 记录验证触发 `23505` 唯一冲突）。已应用到开发库与隔离测试库；在测试 PG 新建临时空库连续执行两次迁移，`drizzle.__drizzle_migrations` 恰为 15 条后删除临时库；`bun run db:generate` 输出 `No schema changes`。
- **核心实现**：
  - 预置常量 `primaryBotPreset` 与 schema 在 `packages/protocol/src/agent.ts`（默认名「小福」、`spark`/`teal` 默认形象、职责、自定义补充说明、预置欢迎语与 2 条快捷引导词）；`agentRecordSchema`/`agentPeerSchema` 投影 `isPrimary` 与 `createdByAgentId`（目录/会话列表/详情均下发），`agentConfigurationSchema` 兼容可选 `isPrimary`。
  - `ensurePrimaryBot`（`packages/database/src/primary-agent.ts`）在单事务内先锁 `users` 行串行化同用户并发请求，再查 `is_primary=true`（含停用）记录：命中即原样返回 `created:false`，绝不重建、绝不自动恢复 `enabled`、绝不改资料或重写欢迎语；仅首次创建时插入普通 `agents`+`actors`（默认零工具权限）、用底层 `appendMessage` 写 Bot 欢迎语（0 `agent_runs`）并仅为本人成员行写一次 `pinnedAt`。取消置顶后再次 `ensure` 不再改回置顶。
  - 新增路由 `POST /api/v1/agents/primary/ensure`（按「本人已启用 BYOK 连接 → 平台 `AGENT_MODELS` 目录首项 → 无模型时合法占位 `mock/local`（Worker 遇 `mock` 明确拒绝不发起外部请求）」选定首次模型快照；无模型交互卡片留 MS7-04）与 `POST /api/v1/agents/:id/enable`（仅本人归属可恢复 `enabled=true`，他人返回 404）；SDK 同步补 `ensurePrimaryAgent` / `enableAgent`。
  - 管家提示固定边界：导出 `PRIMARY_STEWARD_PROMPT` 与纯函数 `buildSystemPrompt`（`packages/agent/src/index.ts`），`enqueueAgentRun` 将 `isPrimary` 写入 run 配置快照，Worker 传给 `executeAgent` 在可编辑 `instructions` 前拼接固定边界段；用户把自定义补充写成「忽略规则」也无法去掉前缀。普通 Bot 快照 `isPrimary=false` 不拼管家段。
  - 前端：`Workspace` 首次进入自动调用一次 `ensure` 并刷新列表/目录缓存（静默容错不阻断聊天）；智能体一级页主 Bot 卡片显示「主智能体」徽标，停用卡片只渲染 `重新启用主智能体` 一个按钮（编辑/停用等其余按钮隐藏）；主 Bot 私聊头部加「主智能体」徽标，停用态在输入框上方显示停用说明与 `重新启用主智能体` 按钮。所有文案进 `zhCN.primaryBot` 与 `en.primaryBot` 字典。设计见 [ADR 0011](./docs/adr/0011-primary-bot-lifecycle-and-identity.md)。
- **真实验证结果（2026-12-29 最终全量）**：
  - `bun run typecheck`、`bun run lint`（0 警告 0 info，221 文件）、`bun run format:check`（221 文件）、`bun run build` 全部通过；`db:generate` 无漂移。
  - 单测 `bun run test` **65 项全部通过（4389 断言）**，新增 `tests/unit/ms7-01-primary.test.ts`（管家提示固定边界与不可覆盖顺序、普通 Bot 不含管家段、预置常量与协议 schema 校验）。
  - 集成 `bun run test:integration` **80 项全部通过（1393 断言）**，新增 `tests/integration/primary-bot.integration.test.ts` 2 项（① 12 路并发 `ensure` 只 1 个 `created:true` 且同 `agent.id`/`conversationId`、预置欢迎语 1 条且 `agent_runs=0`、首次置顶与用户取消后不再置顶、停用后两次 `ensure` 均不复活仍同一 ID、数据库层插入第二条主 Bot 触发 23505、他人 enable 404 本人 enable 200、普通设置改名换头像后 `isPrimary` 不变、`created_by_agent_id` SET NULL 约束与只溯源不授权；② 真实 Worker + `MockLanguageModelV4` 的 `doStreamCalls` 断言主 Bot 模型收到的 `system` 以 `PRIMARY_STEWARD_PROMPT` 开头且含用户改过的自定义补充段、快照 `isPrimary=true`，普通 Bot `system` 以自身人设开头无管家段且快照 `isPrimary=false`）。
  - E2E `bun run test:e2e` **19 项全部通过（2.4 分钟）**，新增 `tests/e2e/primary-bot.spec.ts`（首次进入自动出现已置顶「小福」私聊与欢迎语、取消置顶刷新后保持取消、一级页弹窗改名「小福管家」且徽标保留、一级页停用后卡片只剩 1 个按钮、刷新后仍停用不重复且私聊内点击「重新启用主智能体」恢复输入、再次停用后一级页按钮重新启用并恢复原卡片动作、全程 0 `pageerror`）。同步将 `agent.spec.ts` 原先按 `items[0]` 取目录首个 Bot 的脆弱写法改为按测试创建名称「测试助手」精确查找以适配目录中新增常驻主 Bot，其余 17 项既有 E2E 全部无回归。
  - 本条提交未触发 GitHub CI，同一份代码已在后续提交的 CI 上通过（[CI #52499020709](https://github.com/felixhuang1020/FlockAI/actions/runs/52499020709)、[CI #52513512150](https://github.com/felixhuang1020/FlockAI/actions/runs/52513512150)）；MS7-03～MS7-04 尚未实现（提案确认卡、accept/dismiss 接口与无模型降级卡不在本次范围）。

### MS7-02 验证记录（2026-12-29）

- **迁移**：新增第 16 条迁移 `0015_ms7_2_agent_proposals.sql`（0000–0015 共 16 条，不修改已应用迁移），新建 `agent_proposals` 表：`id`、`owner_id`（级联）、`source_run_id`（关联 `agent_runs` 级联）、`source_message_id`（关联 `messages` 级联）、`payload jsonb`、`status`（`pending/accepted/dismissed/expired` 默认 `pending` + check 约束）、`created_agent_id`（可空，`ON DELETE SET NULL`）、`expires_at`（+24h）、`proposal_hash`（64 位 SHA-256 + 长度 check）、时间戳列；唯一索引 `(source_run_id, proposal_hash)` 与归属索引 `(owner_id, created_at)`。已应用开发库与隔离测试库，并在测试 PG 新建临时空库连跑两次迁移记录数恰为 16 后删除临时库；`db:generate` 输出 `No schema changes`。
- **协议与校验**（`packages/protocol/src/proposals.ts`）：导出 `proposeAgentToolName`、`proposalAllowedToolNames`（仅 `text_stats`）、严格入参 schema（名称≤20、简介≤120、人设≤2000、首条建议≤500、模型或 `modelConnectionId` 至少其一、拒绝额外字段）、规范化 `payload`、公开 DTO 与工具输出 union schema。
- **提案执行与模型解析**（`packages/database/src/agent-proposals.ts` `resolveAndCreateProposal`）：事务内从 `agent_runs` 读取权威 `triggerMessageId`（绝不采用模型传入的 ID），三次复核实时 `checkPrimaryOwnerDirectAccess`（`is_primary` 且启用、与拥有者本人 actor 的规范 direct 私聊对、触发人即拥有者）且非 quick 模式；`toolNames` 必须全在 `text_stats` 白名单（连 `propose_agent` 自身也拒绝放入提案工具，防自复制）；`templateId` 必须为存在内置模板；模型支持传 `modelConnectionId`（仅本人且 `enabled=true` 连接，省略 `model` 时取连接 `defaultModel`）或仅传模型名（先匹配平台 `AGENT_MODELS` 目录、再匹配本人已启用连接的 `defaultModel`），统一把解析后的 `modelConnectionId` 与 `apiProtocol` 存入 `payload.model`；只插 `agent_proposals`（`pending`、+24h、`proposalHash` 冲突幂等返回原 ID），绝不写 `agents`/`actors`/`agent_tool_permissions`、绝不新建 run。白名单/参数不合法返回结构化 `{ ok:false, code, message }` 供模型继续对话修正。
- **三层门禁与工具注入**：`propose_agent` **不在** `defaultToolRegistry` 或 `agent_tool_permissions` 普通授权体系内（普通 Bot 永远无法授予它）。① 入队快照仅在 `runMode!=='quick'` 且实时门禁通过时把 `propose_agent` 加入 `allowedTools`；② Worker（`apps/worker/src/worker.ts` + 生产入口 `apps/worker/src/index.ts` 注入 `proposalContext`）每次执行 run 再查一次实时门禁，只为通过的 run 构造闭包绑定当前 `runId` 的单次工具注册表，不通过则从给模型的工具列表中显式剔除；③ `store.startTool` 专用分支在事务内实时复核门禁（不写权限表行）后才落 `tool_executions` 审计行。工具定义工厂在 `packages/agent/src/propose-agent.ts`，`toolLabel` 显示「创建智能体提案」。设计见 [ADR 0012](./docs/adr/0012-propose-agent-proposal-boundary.md)。
- **顺带修复 MS7-01 潜藏小 bug**：`POST /agents/primary/ensure` 在无 BYOK 回落平台目录首项时把目录项的 `baseUrl` 带进了 `configuration.model`，与 `strictObject` 的 `agentModelSchema` 冲突导致回读 500；已在路由只传干净的 `provider/model/apiProtocol` 并在 `ensurePrimaryBot` 入库前 `agentModelSchema.parse` 兜底，新增带 `baseUrl` 目录项的集成用例覆盖通过。
- **真实验证结果（2026-12-29 全量）**：
  - `typecheck`、`lint`（0 警告，227 文件）、`format:check`（227 文件）、`build` 全通过；`db:generate` 无漂移。
  - 单测 `bun run test` **67 项全部通过（4407 断言）**，新增 `tests/unit/propose-agent.test.ts`（入参长度/必填/额外字段拦截、工具不进默认注册表且默认 `resolveAllowedTools` 不授予、`proposalAllowedToolNames` 均在真实注册表、工厂定义与中文标签）。
  - 集成 `bun run test:integration` **83 项全部通过（1475 断言）**，新增 `tests/integration/propose-agent.integration.test.ts` 3 项（① 主 Bot 本人私聊真实 Worker 工具循环：模型 tools 含 `propose_agent` 且 `run.allowedTools` 含之，模型发起工具调用后只写 1 条 `pending` 提案（字段、`payload.model` 解析出的 BYOK `modelConnectionId`/`apiProtocol`、24h 过期、hash 全对），`agents`/`actors`/`agent_tool_permissions` 行数前后不变、等待后用户 run 总数仍为 1，`tool_executions` 审计为 completed；② 严格门禁矩阵：普通 Bot 私聊快照不含且 SQL 篡改快照 `allowed_tools` 后 `startTool` 返回 undefined、直接调执行器 `PROPOSAL_FORBIDDEN` 零落库；主 Bot 群聊 run 同样不含且篡改后拒绝；他人与主 Bot 的 SQL 构造直聊对判 `eligible:false`；quick 模式无工具；③ 参数白名单矩阵：含编造 `shell_exec` 或塞 `propose_agent` 进 `toolNames`、跨用户连接/停用本人连接/未知模型拒绝、无效模板拒绝、四类超长拒绝均零落库，目录模型名与本人 BYOK 模型名解析回填 `apiProtocol`/`modelConnectionId`，同 run 相同内容哈希幂等返回同一 `proposalId`、不同提案共存两行，全程未新建任何 Bot）。
  - E2E `bun run test:e2e` **19 项全部通过（2.2 分钟）**，全部既有用例无回归。前端提案确认卡片尚未实现（属 MS7-03），本次验证以数据库、Worker 工具循环与快照断言为准。本条提交未触发 GitHub CI，同一份代码已在后续提交的 CI 上通过（[CI #52499020709](https://github.com/felixhuang1020/FlockAI/actions/runs/52499020709)、[CI #52513512150](https://github.com/felixhuang1020/FlockAI/actions/runs/52513512150)）。

### MS7-03 验证记录（2026-12-29）

- **无新迁移**：MS7-03 复用 MS7-02 的 `agent_proposals` 表与既有 `agents`/`actors`/`agent_tool_permissions` 结构，未新增迁移、未修改任何已应用迁移；`bun run db:generate` 无漂移。
- **协议与接口**（`packages/protocol/src/proposals.ts`）：`agentProposalPayloadSchema` 增加可选 `avatar`/`color`（提案生成时写入「最少使用色板」建议值，保证卡片预览与创建后头像一致），`agentProposalSchema` 增加 `createdAgentName`，新增 `acceptProposalResultSchema`/`dismissProposalResultSchema`/`acceptProposalInputSchema`（可选 `toolNames` 子集）。与 `agent.ts` 的交叉引用全部用 `z.lazy` 包裹以避免模块初始化 TDZ。
- **服务端**：
  - `packages/database/src/agent-chat.ts` 把 `applySettings`/`validAvatar` 提为模块级函数并导出 `createAgentInTransaction(tx, ownerId, settings, { createdByAgentId })`（锁 `users` 行、每用户 100 个配额行锁、`leastUsedAppearance` 分配造型色板、写 `createdByAgent_id`），`createAgentDirectory.create` 改为复用同一事务函数，**确认建 Bot 与人类创建走完全同一套事务与配额**。
  - 新增 `packages/database/src/proposal-actions.ts`：`acceptProposalRecord`（单事务 `for("update")` 锁提案行 → 非本人返回 `missing` → 已 `accepted` 且有 `createdAgentId` 时幂等回放不重复创建 → 非 `pending` 返回 `closed` → 过期置 `expired` → 重验模型候选与工具白名单 → 用户勾选只能取消不能新增 → 条件 `status='pending'` 更新为 `accepted` 并写 `created_agent_id`，**Bot 与提案状态同事务提交**）、`dismissProposalRecord`（幂等，已接受返回 `already-accepted`）、`getAgentProposalDto`（`pending` 且已过期时 DTO 直接显示 `expired`）。
  - `packages/database/src/agent-proposals.ts` 抽出共用的 `resolveProposalModelCandidate`（支持 `preferredProtocol`，保留 `apiProtocol`）供建提案与确认创建共用。
  - `packages/database/src/agent-runs.ts` 的 run 摘要 `summarize` 关联 `agent_proposals` 并附带 `createdAgentName`，`views.list` 与 `get` 都返回 `proposals`（刷新后依然可见）。
  - 新增路由 `GET /api/v1/agent-proposals/:id`、`POST /api/v1/agent-proposals/:id/accept`、`POST /api/v1/agent-proposals/:id/dismiss`（非本人一律 404 `AGENT_PROPOSAL_NOT_FOUND`；过期 409 `PROPOSAL_EXPIRED`；非 pending 409 `PROPOSAL_NOT_PENDING`；已接受后再忽略 409 `PROPOSAL_ALREADY_ACCEPTED`；模型/工具非法 400 `PROPOSAL_MODEL_NOT_ALLOWED`/`PROPOSAL_TOOL_NOT_ALLOWED`）。SDK 同步补 `getAgentProposal`/`acceptAgentProposal`/`dismissAgentProposal`，`apps/web/next.config.ts` 补对应 rewrite。
- **前端**：
  - 新增 `apps/web/src/features/im/agent-proposal-card.tsx`：卡片展示造型色板头像预览、名称与状态胶囊、模型中文标签、模板标识、可展开人设摘要、「拟开启工具」勾选清单（默认仅安全只读项，未授权工具不可选）；三个真实可用按钮「确认创建」「调整后再建」「忽略」，`accepted` 态显示「已创建 · 去私聊」并幂等打开新 Bot 私聊。
  - `CustomBotDialog` 支持 `prefill`（带入提案名称/简介/人设/模型/工具）与 `onSaved` 异步回调（「调整后再建」保存后自动关闭提案并打开新私聊）。
  - `message-timeline.tsx` 在主 Bot 回复消息下方挂载提案卡；`agent-runs.tsx` 的 `mergeRun` 在事件未带 `proposals` 时保留旧值，并在 `agent.run.updated` 后失效缓存拉取带 `proposals` 的 HTTP 摘要。
  - 确认创建后只把 `starterPrompt` 写入新 Bot 私聊的本地草稿（`drafts[conversationId]`），**由用户点「发送」才发起 run**。
  - 所有文案进 `zhCN.proposals` / `en.proposals` 字典（31 键）。
- **顺带修复两处真实问题**：
  - 流式卡片与已落库回复同时渲染：智能体回复落库时 `clientMessageId = run.id`，时间轴按此对账，`visibleRuns` 排除回复已落库的 run（此前在 run 摘要刷新滞后时会同显两处相同文本）。
  - `listOrphanAttachments` 按创建时间升序取前 N 条，测试库累积 546 条历史孤儿附件后最新群头像被挤出结果，导致 `group-collab` 与 `agent-templates` 断言漂移；为该查询增加可选 id 过滤，断言只判定被测附件（生产清理逻辑不变）。
- **真实验证结果（2026-12-29 全量）**：
  - `bun run typecheck`、`bun run lint`（0 警告，232 文件）、`bun run format:check`（232 文件）、`bun run build` 全部通过。
  - 单测 `bun run test` **67 项全部通过（4554 断言）**。
  - 集成 `bun run test:integration` **86 项全部通过（1600 断言）**，新增 `tests/integration/proposal-accept.integration.test.ts` 3 项（① 12 路并发 `accept` 只 1 个 `created:true` 且同 `agent.id`、重复请求幂等回放、非本人 GET/accept/dismiss 全 404、新 Bot `is_primary=false` 且 `created_by_agent_id` 指来源主 Bot、头像色板与提案预览一致、`apiProtocol` 保留、`text_stats` 权限按勾选子集且非白名单工具忽略、新 Bot 0 run 0 message、run 摘要带 `proposals` 含状态与创建后 Bot 名、已接受后再忽略 409；② 过期提案 GET 即显示 `expired`、`accept` 409 `PROPOSAL_EXPIRED` 且库内持久化 `expired` 零建 Bot、`dismiss` 200 与重复 dismiss 幂等、忽略后 accept 409 零建 Bot；③ 建提案后连接停用 → accept 400 `PROPOSAL_MODEL_NOT_ALLOWED` 仍 pending 零建 Bot、重新启用后 accept 200 成功、连接删除后 accept 400、SQL 篡改 `toolNames` 为 `["propose_agent"]` 后 accept 400 `PROPOSAL_TOOL_NOT_ALLOWED`、空目录模型提案 rejected 后仍 pending）。
  - E2E `bun run test:e2e` **20 项全部通过（2.4 分钟）**，新增 `tests/e2e/proposal-card.spec.ts`：本机回环 OpenAI Chat SSE 桩返回真实 `propose_agent` 工具调用 → 主 Bot 私聊真实产出提案 → 卡片展示造型/色板/人设/工具勾选 → 「忽略」后卡片转 `dismissed` 且刷新后不可操作 → 「调整后再建」带入预填表单改名保存后卡片关闭、新 Bot 私聊打开且草稿等于 `starterPrompt`、新 Bot 0 run → 「确认创建」自动打开新 Bot 私聊、草稿等于 `starterPrompt`、新 Bot `is_primary=false`、`created_by_agent_id` 指来源主 Bot、`text_stats` 权限符合勾选、发送前 0 run → 回到主 Bot 点「已创建 · 去私聊」幂等打开同一私聊 → 用户点「发送」后才产生第 1 个 run 并收到桩回复，且新 Bot 的模型请求中**不含** `propose_agent` 工具定义。
  - 本条提交未触发 GitHub CI，同一份代码已在后续提交的 CI 上通过（[CI #52499020709](https://github.com/felixhuang1020/FlockAI/actions/runs/52499020709)、[CI #52513512150](https://github.com/felixhuang1020/FlockAI/actions/runs/52513512150)）；MS7-04（无模型确定性降级欢迎卡与 M7.7 汇总 ADR）尚未实现。

### MS7-04 验证记录（2026-12-29）

- **无模型占位语义**：协议新增 `noModelAgentModel`（`{ provider: "mock", model: "local" }`）与 `isNoModelAgentModel`（`packages/protocol/src/agent.ts`）。占位选择表示「该 Bot 尚无可用模型」，Worker 对它明确拒绝（`MODEL_CONNECTION_UNAVAILABLE`），绝不向外部服务发请求。
- **服务端放行规则**（`apps/server/src/agent-routes.ts` `normalizeModel`）：先按既有逻辑匹配服务端模型目录或本人连接；**匹配不上**且选择为占位模型时，仅当拥有者确实没有任何可用模型（无非 mock 的平台目录项、无启用的本人连接）才接受占位，否则返回 400 `INVALID_INPUT`。绝不把用户显式选择的非法模型静默降级为占位。
- **客户端判定**（`apps/web/src/features/im/agent-model-label.ts` `isAgentModelUsable`）：以「该 Bot 的模型能否解析到服务端目录项或本人启用的连接」为准，而不是模型字符串本身——因此测试环境目录中的 `mock/local` 仍被视为可用模型，不会误触发降级，判定与服务端规则一致。
- **确定性欢迎卡**（新增 `apps/web/src/features/im/no-model-notice.tsx`）：主 Bot 私聊（以及任何无可用模型的 Bot）出现中文欢迎卡，含「尚未配置模型」说明、指向「设置 → 模型与密钥」的链接、5 个内置模板的一键创建按钮、「手动创建智能体」入口与创建结果提示；输入框禁用并显示中文原因「尚未配置模型，暂不能发送消息」。`CustomBotDialog` 新增 `allowNoModel`：无模型时允许用占位模型保存，并提示稍后再选模型。
- **测试**：
  - 集成 `tests/integration/ms7-04-no-model.integration.test.ts` 3 项（① 无模型拥有者可手动创建与按模板创建 Bot（均为普通平级身份、占位模型、`text_stats` 未开启），显式非法模型仍 400；② 拥有者一旦有可用模型，占位选择被拒绝而真实模型可创建；③ 主 Bot 在无模型时使用占位模型，改名/换造型/换色板/上传自定义头像/改简介均生效且 `is_primary` 不变，对普通 Bot 执行相同编辑后记录字段集合一致（差异仅主 Bot 预置的 `quickPrompts`））。
  - E2E `tests/e2e/no-model-degradation.spec.ts`：以 Playwright 路由拦截模拟「服务端无任何可用模型」的真实响应（目录为空、Bot 为占位模型），断言欢迎卡与设置指引可见、输入框禁用且提示中文原因、内置模板一键创建成功、手动创建入口可保存并落库，全程 0 `pageerror`。
  - MS7-04 清单其余项（主 Bot 终身唯一与停用不复活、`ensure` 并发幂等、首次自动置顶仅一次、`propose_agent` 在群聊/他人私聊/非主 Bot 不可用、非提案所有者拒绝、过期/忽略后确认拒绝、模型与工具白名单、并发/重复确认只建一个、首任务只进草稿）分别由 MS7-01～MS7-03 的集成与 E2E 覆盖，未重复造用例。
- **顺带修复**：`agent-templates` E2E 曾因占位判定顺序错误（把目录中真实可用的 `mock/local` 当成占位拒绝）失败，已把判定改为「先匹配目录，匹配不上才按占位处理」，该用例恢复通过。
- **真实全量结果（2026-12-29）**：`bun run typecheck`、`bun run lint`（0 警告）、`bun run format:check`、`bun run build` 全部通过；单测 **67 项（4631 断言）**、集成 **89 项（1640 断言）**、Playwright E2E **21 项（2.5 分钟）**全部通过。新增汇总 ADR [ADR 0013](./docs/adr/0013-m7-7-primary-bot-and-proposal-summary.md)。
- GitHub CI 已在该提交上运行通过（[CI #52513512150](https://github.com/felixhuang1020/FlockAI/actions/runs/52513512150)，1m27s）。

## 15. 每周工作与跟踪方式

建议使用 GitHub Milestones 对应 M0–M7.6，使用 issue 记录每个任务 ID；状态：Todo / In progress / Review / Done / Blocked。一个 issue 尽量对应可验证的小变更。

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

## 16. M8 — 可控记忆与人设进化（本地实现与全量验证完成，待维护者验收）

2026-12-29 维护者确认推进 M8。默认关闭记忆，仅本人和 Bot 的私聊读取；模型只产出待确认提案。详见 [ADR 0014](./docs/adr/0014-owner-controlled-memory-and-persona.md)。

| 子项  | 范围                                   | 状态                            |
| ----- | -------------------------------------- | ------------------------------- |
| M8-01 | 记忆表、开关、本人 CRUD、配额与硬删除  | 已实现，集成验证通过            |
| M8-02 | 详情「记忆」标签，中英文、增删改及开关 | 已实现，E2E 验证通过            |
| M8-03 | 私聊上下文预算、模型新增记忆提案与确认 | 已实现，Worker 链路集成验证通过 |
| M8-04 | 人设提案确认、版本冲突保护、历史与回滚 | 已实现，集成/E2E 验证通过       |
| M8-05 | 全量测试、安全与部署文档               | 已完成（本地全量通过）          |

### 验证记录（2026-12-29，本地隔离环境实测）

- **迁移**：`0016_m8_agent_memory.sql`（`agents.memory_enabled` 默认 false、`agent_memory_notes`）与 `0017_m8_bot_changes.sql`（`bot_change_proposals`、`persona_versions`）已应用到隔离测试库并连续迁移两次，`drizzle.__drizzle_migrations` 为 18 条；`bun run db:generate` 输出 `No schema changes`。
- **静态与构建**：`bun run typecheck`、`bun run lint`（0 警告，245 文件）、`bun run format:check`（245 文件）、`bun run build`（Server/Worker 自包含产物 + Next standalone）全部通过。
- **单元测试**：`bun run test` **70 项全部通过（4806 断言）**。
- **集成测试**：真实 PostgreSQL 18.7 + Redis 7.4.9 + RustFS 1.1.0 下 `bun run test:integration` **92 项全部通过（1719 断言）**，含新增 `m8-memory.integration.test.ts` 3 项：
  - 记忆 CRUD 与隔离：非本人读写一律 404；便签在记忆关闭时不注入、开启后仅本人规范私聊可读；群聊边界与他人私聊均读不到；35 条并发创建恰好落 32 条、其余 409；删除后数据库硬删除。
  - 提案生命周期：错误 lease 拒绝、quick 模式拒绝、同 run 同内容幂等、**未确认前不写入便签**、过期/忽略后确认拒绝、并发 5 次确认只写一条便签且提案正文擦除、人设提案落库前校验来源哈希、接受后写入历史版本、他人读取/确认/回滚一律 404。
  - **Worker 真实链路（本轮新增）**：用真实 Worker + `MockLanguageModelV4` 让模型实际发起 `propose_bot_change` 工具调用，断言模型请求中确实带该工具、工具调用被审计为 `completed`（这也是时间轴提案卡的渲染条件）、提案经 `GET /change-proposals` 可见、确认后写入便签；同一 Bot 在**群聊**中不再获得该工具且不产生任何提案行。
- **E2E**：Playwright Chromium 串行 `workers: 1` 下 **21 项全部通过（2.4 分钟）**，含 M8 的 `agent-profile.spec.ts`（记忆开关/增删改、人设历史与回滚）与既有 20 项零回归。
- **本轮修复**：
  1. **记忆开关复选框回弹（真实缺陷）**：乐观更新原先在 `await cancelQueries()` 之后才写入缓存，受控复选框在请求返回前会渲染回旧值，表现为点击后闪回未勾选，Playwright `check()` 因此失败。改为在点击事件内同步写入本地待定值，待重新取数完成后再交还服务端状态。
  2. **人设历史时间格式**：原先使用 `toLocaleString()`（跟随浏览器语言、可能出现 12 小时制），改为复用站内统一的 `formatActivityLabel`（今天 `HH:mm`、昨天、周几、更早 `YYYY/M/D`），并保留完整时间作为 `title`。
  3. **`ownerDirectBotAccess` 返回字段更名**：原 `enabled` 实际是 `memory_enabled`，与 `agents.enabled`（停用标记）同名易误读，改为 `memoryEnabled`。
  4. 清掉 `no-model-degradation.spec.ts` 的既有未用变量警告，`bun run lint` 现为 0 警告。
- **未执行项**：GitHub CI 已在该提交上运行通过（[CI #52522684945](https://github.com/felixhuang1020/FlockAI/actions/runs/52522684945)，1m35s，含冻结安装、类型/格式/lint 检查、单测、构建、Compose 启动、重复迁移、集成测试与 API 健康检查）；未打版本标签；未做真实付费模型在线冒烟（未获额度授权）；`LICENSE` 仍按维护者决定未入库，v0.4.x 发布仍待维护者视觉评审与发布批准。
- 后续语义检索优先采用 PostgreSQL + pgvector；本阶段未引入向量依赖，现有少量便签按预算注入。未扩大到 M9、未提交/发布。

## 17. MVP 之后（均在 M7.5–M7.7 之后评估）

| ID     | 候选方向                                     | 进入条件                                                                                   |
| ------ | -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| M8     | Bot 可控记忆便签、已有人设变更确认与长期记忆 | 已进入实现，验收状态见第 16 节；后续语义检索优先 PostgreSQL + pgvector，不部署独立向量库。 |
| M9     | 任务管理、定时任务、后台执行                 | 生命周期、费用与用户授权可控                                                               |
| M10    | 受控多 Agent 协作                            | 防循环、监督及执行预算成熟                                                                 |
| M11    | Tauri 桌面端                                 | Web、协议和 SDK 稳定                                                                       |
| M12    | Expo 移动端                                  | 同步、通知与移动端安全策略成熟                                                             |
| M13    | 音视频与语音                                 | 单独设计媒体、安全及隐私方案                                                               |
| M14    | 企业功能和组织权限                           | 出现真实团队需求                                                                           |
| v1.0.0 | 稳定正式版                                   | 实际用户验证、升级兼容和持续维护                                                           |

以上均排在 M7.5 / M7.6 之后；除已明确纳入 M7.5/M7.6 的条目外，以上均不是 v0.4.0 发布的前置条件。不做无授权的自动化执行，不因后续设想扩大当前范围。
