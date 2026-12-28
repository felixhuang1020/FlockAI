# FlockAI

**Open-source AI Native Messenger**

Where humans and AI flock together.

让人与 AI 在同一个空间中交流、协作和完成任务。

[工程规范](./AGENTS.md) · [开发路线](./ROADMAP.md)

## 项目介绍

FlockAI 是一个面向个人和团队的开源、可自托管的 AI 原生即时通信平台。它将真人私聊、多人群聊和 AI Agent 放在统一的会话系统中，让 Agent 像团队成员一样参与讨论、调用工具并辅助完成任务。

产品理念参考现代即时通信与 AI 协作产品，但 FlockAI 是独立设计的项目，不隶属于或复制 WhatsApp、Grok Bot、Teamily AI。

> **M6 提供人机群协作。** 在 AI 私聊基础上，自己的 Agent 可以作为群成员加入群聊，被结构化 @mention 后流式回复并群内共享；支持取消、失败重试、工具安全摘要与单独授权的执行审计。真人私聊和群聊仍可使用。当前未发布版本。

## 产品目标

| 能力       | 说明                                   | 目标版本 |
| ---------- | -------------------------------------- | -------- |
| 即时通信   | 好友、私聊、群聊、实时消息、未读及历史 | v0.1.0   |
| AI 私聊    | Agent 配置、多模型、流式输出、工具调用 | v0.2.0   |
| AI 群协作  | 群组中的真人与 Agent、@Agent、共享回复 | v0.3.0   |
| 图片与文件 | 私有对象存储、授权附件                 | v0.4.0   |
| 自托管     | Docker Compose、迁移、配置与部署指南   | v0.4.0   |
| 原生客户端 | Tauri / Expo                           | 后续候选 |

第一版不包含音视频、端到端加密、无人监督的自主多 Agent 调度、企业 SSO 或计费。Agent 默认只在会话授权范围内处理必要上下文及允许的工具。

### 使用场景（目标）

- 与朋友或同事进行普通实时聊天。
- 创建专门用于研究、写作或开发的 AI Agent，与它私聊。
- 将不同 Agent 邀请进同一项目群，通过 @ 明确发起任务，让成员共享 AI 回复。
- 在个人或团队服务器上自托管，并通过配置切换模型供应商。

## 技术栈

| 模块                 | 选型                                               |
| -------------------- | -------------------------------------------------- |
| 语言、包管理与工作区 | TypeScript、Bun、Bun Workspaces                    |
| Web                  | Next.js App Router、React、Tailwind CSS、shadcn/ui |
| 客户端状态           | TanStack Query、Zustand                            |
| API 与实时消息       | Hono + Bun、REST、WebSocket                        |
| Agent                | Vercel AI SDK、Zod、受控 MCP                       |
| 存储                 | PostgreSQL、Drizzle ORM、Redis                     |
| 任务                 | BullMQ + Redis                                     |
| 认证                 | Better Auth                                        |
| 附件                 | S3 兼容存储 / MinIO                                |
| 测试                 | bun:test、Playwright                               |
| 部署                 | Docker Compose                                     |

M0 固定 Bun 1.4.5、Next.js 16.5.3、Hono 5.0.6、Drizzle ORM 0.45.4 和 PostgreSQL 18.7。M1 使用 Better Auth 1.7.32 和 Playwright 1.66.1。M4 使用 Vercel AI SDK 7.1.21、BullMQ 6.9.3、ioredis 6.2.0 和 Redis 7.4.9。M6 未新增第三方运行时依赖。应用依赖由 `bun.lock` 锁定。表中其他能力按里程碑引入。

## 架构（目标）

```mermaid
flowchart TD
    User["Human / Web Client"] --> Web["Next.js Web"]
    Web -->|"Authenticated REST"| Server["Hono Server"]
    Server -->|"Authorized WS events"| Web
    Server --> DB[("PostgreSQL")]
    DB --> Outbox["Outbox Dispatcher"]
    Outbox --> Redis[("Redis / BullMQ")]
    Redis --> Worker["Agent Worker"]
    Worker --> SDK["Vercel AI SDK"]
    SDK --> Models["Model Providers"]
    SDK --> Tools["Authorized Tools / MCP"]
    Worker --> DB
    Worker -->|"Authorized real-time events"| Redis
    Redis --> Server
    Server --> Files[("S3 / MinIO")]
```

目标设计采用模块化单体与独立任务 Worker。PostgreSQL 持久化会话、消息和运行状态；Redis 支持队列和跨进程分发；WebSocket 推送实时事件。真人消息与 Agent 消息共享统一的身份和消息协议，群成员收到同一次 AI 执行的结果。

## 当前项目结构

```text
apps/web            Next.js Web、账户页面和 IM 工作区
apps/server         Hono API、认证、WebSocket 和 IM outbox 投递
apps/worker         独立 Agent 队列消费和 Harness outbox 投递
packages/agent      模型适配、流式执行、上下文与预算
packages/tools      工具契约与注册表、确认/allowlist 策略、MCP allowlist 与 SSRF 网络守卫
packages/auth       Better Auth 服务端配置
packages/database   Drizzle schema、迁移和用户身份查询
packages/im         好友、会话权限和消息协议映射
packages/protocol   REST 与 WebSocket 的共享 Zod 契约
packages/sdk        浏览器 IM API、事件连接和消息合并
tests               独立 PostgreSQL 集成测试和 Playwright E2E
packages/shared     请求超时工具
.github/workflows   GitHub Actions 工作流
```

根包名为 `flockai`，内部包统一使用 `@flockai/*`。

## 本地开发

准备 Git、Bun 1.4.5 和可连接到 Docker daemon 的 Docker Compose。在项目根目录执行以下命令。首次复制配置后，在 `.env` 中设置本地 PostgreSQL 密码，在 `DATABASE_URL` 中填写同一密码的 URL 编码形式。运行 `openssl rand -hex 32` 生成 `BETTER_AUTH_SECRET` 并填入 `.env`。

```bash
bun install --frozen-lockfile
test -e .env || cp .env.example .env
```

```bash
docker compose up -d --wait postgres
bun run db:migrate
bun run dev
```

从首页进入注册或登录，登录后可进入工作区和个人资料页。登录、资料与私聊 HTTP 请求使用与 Web 相同的浏览器来源，由 Next.js 转发给 Hono。打开 [Web 健康检查页](http://127.0.0.1:3000/)。页面会从浏览器请求 [API 存活端点](http://127.0.0.1:3001/api/v1/healthz)，并允许重新检查或在失败后重试。用 `127.0.0.1` 访问默认 Web 地址，使浏览器来源匹配 `APP_ORIGIN`。

```bash
curl -fsS http://127.0.0.1:3001/api/v1/healthz
curl -fsS http://127.0.0.1:3001/api/v1/readyz
```

`healthz` 返回 `{"status":"ok"}`，表示 API 进程可响应。`readyz` 在 PostgreSQL 可用且当前认证、IM 数据表存在时返回 `{"status":"ready"}`，否则返回 HTTP 503。首份迁移创建 `flockai` schema，M1 迁移增加认证表与人类身份表，M2 迁移增加会话、成员、消息和 outbox，M3 增加好友关系、群成员权限、读游标和引用。M4 增加独立的 Harness 数据表，M5 补齐 Agent actor 与私聊运行关联，M6 增加结构化提及表和 run 的 Agent 成员版本、工具确认快照列。Drizzle 将执行记录写入 `drizzle.__drizzle_migrations`。在同一数据库重复执行迁移只会应用尚未执行的版本。

前台按 Ctrl+C 停止 Web 和 API，再运行 `docker compose stop postgres` 停止开发数据库，数据保存在命名卷中。若端口冲突，调整下表中对应配置。改 PostgreSQL 端口时同步修改 `DATABASE_URL`。

### 环境变量

| 变量                                        | 默认值或要求                                       | 用途                                                                              |
| ------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`                         | 首次启动前设置                                     | Compose 初始化开发数据库所用密码。已有卷沿用初始化时的密码                        |
| `POSTGRES_PORT`                             | `55432`                                            | 主机回环地址上的 PostgreSQL 端口                                                  |
| `DATABASE_URL`                              | 必填                                               | API 就绪检查和迁移使用的服务端连接串                                              |
| `PORT`                                      | `3000`                                             | Web 端口，修改后同步更新 `APP_ORIGIN`                                             |
| `APP_ORIGIN`                                | `http://127.0.0.1:3000`                            | Hono 允许的单个 Web 来源                                                          |
| `SERVER_PORT`                               | `3001`                                             | API 端口，修改后同步更新公开 API 和 WebSocket 地址                                |
| `BETTER_AUTH_URL`                           | 默认沿用 `APP_ORIGIN`                              | 浏览器可访问的认证来源，必须与 `APP_ORIGIN` 一致                                  |
| `BETTER_AUTH_SECRET`                        | 必填                                               | 服务端认证密钥，至少 32 个字符                                                    |
| `INTERNAL_API_ORIGIN`                       | `http://127.0.0.1:<SERVER_PORT>`                   | Web 转发 HTTP 请求使用的 API 地址，构建和运行时保持一致                           |
| `AUTH_RATE_WINDOW_SECONDS`                  | `60`                                               | 注册和登录限流时长                                                                |
| `AUTH_SIGN_UP_LIMIT`、`AUTH_SIGN_IN_LIMIT`  | `10`、`20`                                         | 每个 API 进程在窗口内允许的注册和登录请求数                                       |
| `NEXT_PUBLIC_API_ORIGIN`                    | `http://127.0.0.1:3001`                            | 浏览器访问的公开 API 地址，生产构建时写入 Web 构建产物                            |
| `NEXT_PUBLIC_WS_ORIGIN`                     | HTTP 页面沿用公开 API 地址，HTTPS 页面使用同源 WSS | 浏览器使用的 WebSocket 来源，构建时注入                                           |
| `IM_PAGE_SIZE`                              | `30`                                               | 会话和消息的默认分页大小，单页最多 100 条                                         |
| `IM_MESSAGE_LENGTH`、`IM_WRITES_PER_MINUTE` | `4000`、`120`                                      | 正文长度上限以及单个 Actor 每分钟可发起的私聊和发送请求总数                       |
| `IM_SOCKETS_PER_ACTOR`、`IM_MAX_SOCKETS`    | `8`、`256`                                         | 单个 Actor 和单个 API 进程的 WebSocket 连接上限                                   |
| `AGENT_MODELS`                              | `[]`（空数组时不可新建 Agent）                     | 可选模型清单 JSON，按供应商在 Worker 配置 `OPENAI_API_KEY` 或 `ANTHROPIC_API_KEY` |

`.env` 仅在本机保存，服务端凭据不得放到 `NEXT_PUBLIC_*` 变量中。开发环境服务绑定主机回环地址。生产模式要求 HTTPS。注册与登录按端点在单个 API 进程内共享限流额度，客户端提交的转发 IP 头不参与限流。M1 支持修改显示名，邮件验证与找回密码仍待安排。

### 常用命令

| 命令                       | 功能                                                    |
| -------------------------- | ------------------------------------------------------- |
| `bun run dev`              | 同时启动 Web 和 API                                     |
| `bun run dev:worker`       | 独立启动 Harness Worker                                 |
| `bun run build`            | 构建 Hono API、Worker 和 Next.js Web                    |
| `bun run typecheck`        | 检查所有工作区的 TypeScript                             |
| `bun run lint`             | 执行 Biome lint                                         |
| `bun run format:check`     | 检查 Biome 格式                                         |
| `bun run test`             | 单元测试（API、协议、工具策略/SSRF、Agent 上下文、SDK） |
| `bun run test:integration` | 使用独立 PostgreSQL 和 Redis 验证 IM、AI 私聊与群协作   |
| `bun run test:e2e`         | 使用 Chromium 验证认证、真人聊天、AI 私聊和群协作       |
| `bun run db:generate`      | 从 Drizzle schema 生成 SQL 迁移和快照                   |
| `bun run db:migrate`       | 将已审查的迁移应用到配置的数据库                        |

### 本地验收环境

下面的命令使用独立 Compose 项目和数据库。首次启动该测试项目时执行 `createdb`。验收结束后可用 `docker compose -p flockai-local-test stop postgres redis` 停止容器。

```bash
export POSTGRES_PASSWORD=flockai-test-only POSTGRES_PORT=55433 REDIS_PORT=56381
docker compose -p flockai-local-test up -d --wait postgres redis
docker compose -p flockai-local-test exec -T postgres createdb -U flockai flockai_test
export TEST_DATABASE_URL="postgresql://flockai:${POSTGRES_PASSWORD}@127.0.0.1:55433/flockai_test"
export TEST_REDIS_URL="redis://127.0.0.1:56381"
DATABASE_URL="$TEST_DATABASE_URL" bun run db:migrate
bun run test:integration
bun --bun playwright install chromium
bun run test:e2e
```

集成与 E2E 脚本要求 `TEST_DATABASE_URL` 是回环地址上的 `flockai_test` 数据库。集成测试和 AI/群协作 E2E 还需要独立的回环 `TEST_REDIS_URL`。集成测试会短暂停止该 Redis 实例处理命令以验证恢复。Playwright 临时使用 Web 端口 3300 和 API 端口 3301。运行前停掉同一工作目录中的其他 Next.js 开发进程。由于 E2E 在测试进程内为不同用例注入不同 mock 模型并共享测试库 `agent_runs` outbox，Playwright 配置 `workers: 1` 串行执行用例。

验收结果见 [M5 进度](./ROADMAP.md#9-m5--ai-私聊w10) 与 [M6 进度](./ROADMAP.md#10-m6--人机群协作w1113)。

### AI 私聊

在 `.env` 中配置 `AGENT_MODELS`，值为由 `provider` 和 `model` 组成的 JSON 数组。模型清单为空时，工作区无法创建新 Agent。按供应商在 Worker 配置 `OPENAI_API_KEY` 或 `ANTHROPIC_API_KEY`。实际调用会把当前私聊中的有限可见文本发送给所选供应商，并消耗对应额度。

启动 PostgreSQL 和 Redis，应用迁移并运行 `bun run dev`。在另一个终端运行 `bun run dev:worker`。在工作区选择「新建会话 → Agent 私聊」，配置名称、头像、人设、模型和可选的只读文本统计工具，然后开始私聊。

生成中的回复可以取消。失败后可以在原触发消息下重试，刷新或重连会恢复快照或已落库的最终回复。归档保留 Agent 身份和消息历史，停止发起新的生成。Agent 私聊仅对 Agent 所有者开放。

| 方法与路径                                 | 用途                                      |
| ------------------------------------------ | ----------------------------------------- |
| `GET/POST /api/v1/agents`                  | 查询自己的 Agent 和可选模型，或创建 Agent |
| `GET/PATCH/DELETE /api/v1/agents/:id`      | 读取、编辑或归档自己的 Agent              |
| `POST /api/v1/conversations`               | 用 Agent 的 `peerActorId` 创建或打开私聊  |
| `GET /api/v1/conversations/:id/agent-runs` | 获取有权查看的近期运行状态和快照          |
| `GET /api/v1/agent-runs/:id`               | 获取单次运行状态、快照和工具摘要          |
| `POST /api/v1/agent-runs/:id/cancel`       | 取消排队或正在执行的 run                  |
| `POST /api/v1/agent-runs/:id/retry`        | 为失败 run 创建关联尝试                   |

浏览器通过 `agent-dm` 能力接收 Agent 事件。增量缺口通过 HTTP 快照补齐，正式回复使用原有消息接口按 `seq` 补拉。使用上面的隔离环境运行 `bun run test:e2e tests/e2e/agent.spec.ts`，可用 mock 模型验证私聊流程。详见 [M5 AI 私聊 ADR](./docs/adr/0004-m5-agent-private-chat.md)。

### 人机群协作

只有 **Agent 所有者** 可以把自己的已启用 Agent 添加进群（普通成员也能添加自己的 Agent；群主和管理员可按原有规则邀请真人好友）。创建群时勾选「我的 Agent」后必须勾选数据告知确认；群内已有 Agent 时，可在「群信息 → 群成员 → 邀请我的 Agent」选择并确认告知。Agent 在群内角色固定为 `member`，不能被设为管理员；群内成员可随时看到 AI 数据处理范围提示（触发消息与双方可见的近期上下文会发送给模型供应商，回复群内共享）。

在群输入框点击 `@` 或输入 `@` 打开提及列表，选中后生成结构化提及标签。只有被 `mentionActorIds` 明确提及的群内启用 Agent 会触发 run；正文里手写 `@名字` 不触发，AI 回复也不会触发其他 Agent。同一会话同一 Agent 串行执行，不同 Agent 受限并行。所有能看到触发消息的当前群成员都能实时看到同一份流式增量和最终回复；晚入群成员看不到入群前的 run。触发者本人或 Agent 所有者可以取消或重试失败的 run（最多 3 次尝试）；重试不会自动恢复已确认的副作用工具授权，需重新显式确认。

群内公开的 `tools` 只有固定标签与状态摘要，不展示工具参数或原始结果。`GET /api/v1/agent-runs/:id/audit` 仅对触发者或 Agent 所有者开放，返回模型、用量、工具快照与状态时间线，不返回工具输入输出原文。默认第一方注册表只提供只读 `text_stats`；工具策略层支持副作用工具按 run 确认，MCP 工具受 `server` + `tool` 双层 allowlist 约束且默认全拒——外部第三方 MCP server 的实际网络/进程连接默认不开启（详见 ADR 的范围记录）。`@flockai/tools` 同时提供 SSRF 地址校验、逐跳重定向复验、大小/类型限制与滑动窗口限流守卫。

| 方法与路径                                 | 群协作相关入参与用途                                                                          |
| ------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `POST /api/v1/conversations`               | 建群可附 `agentActorIds` 与 `agentDataNoticeAccepted: true`                                   |
| `POST /api/v1/conversations/:id/members`   | 邀请 Agent 时提交其 actor `actorId` 与 `agentDataNoticeAccepted: true`                        |
| `POST /api/v1/conversations/:id/messages`  | 可附 `mentionActorIds`（结构化提及）与 `confirmedTools`（本次触发确认的工具名，默认空）       |
| `GET /api/v1/conversations/:id/agent-runs` | 当前有效成员获取其对触发消息可见的近期 run 摘要与运行中快照                                   |
| `GET /api/v1/agent-runs/:id`               | 获取单次 chat run 状态、快照和安全工具摘要                                                    |
| `GET /api/v1/agent-runs/:id/audit`         | 仅触发者或 Agent 所有者获取执行审计详情                                                       |
| `POST /api/v1/agent-runs/:id/cancel`       | 触发者或 Agent 所有者取消排队或运行中的 run                                                   |
| `POST /api/v1/agent-runs/:id/retry`        | 触发者或 Agent 所有者对最新失败 run 重试；可选 JSON 体 `{ "confirmedTools": [...] }` 重新确认 |

WS 订阅沿用 `hello` 的 `agent-dm` 能力（群聊同时声明 `group-im`），接收 `agent.run.updated` / `agent.run.delta` / `agent.run.refresh` 与正常 `message.created`。使用隔离环境运行 `bun --bun playwright test tests/e2e/group-agent.spec.ts` 可用 mock 模型验证双真人双 Agent 群协作。详见 [M6 群协作 ADR](./docs/adr/0005-m6-group-collaboration.md)。

### 独立 Agent Harness

默认的 `bun run dev` 启动真人 IM。需要检查独立 Worker 的启动时，先启动 Redis 和 PostgreSQL，再应用迁移。

```bash
docker compose up -d --wait postgres redis
bun run db:migrate
bun run dev:worker
```

Worker 检查 Harness 数据表及 Redis 连接，就绪时输出 `AGENT_WORKER_READY`。按 Ctrl+C 停止 Worker。`REDIS_URL` 默认 `redis://127.0.0.1:56379`，若修改主机 `REDIS_PORT`，需同步修改连接串。`AGENT_LIMITS` 可通过 JSON 覆盖上下文、输出 token、总 token、步数、工具调用、时长、每日额度与并发默认值。可选的 `OPENAI_API_KEY` 和 `ANTHROPIC_API_KEY` 均只由 Worker 读取。实际模型调用需单独授权。

使用上面的隔离验收环境运行 `bun --env-file=.env.test test tests/integration/agent.integration.test.ts`，即可通过 mock 模型独立创建、执行、取消和重试 run。占位、最新流式快照、最终输出及事件保存在 Harness 中。测试入口只提交由 Agent 所有者本人在可访问会话中发送的触发消息，工具只提供不读取外部资源的 `text_stats`。设计与恢复语义见 [M4 Harness ADR](./docs/adr/0003-m4-agent-harness.md)。

### 联系人、私聊和群聊

在工作区打开「联系人」，按显示名或 Actor ID 搜索。好友申请由收件人接受或拒绝。可以从好友列表打开私聊，也可以粘贴对方主动分享的 Actor ID 发起私聊。

创建群聊时可以选择已接受的好友。群主可任免管理员，群主和管理员可邀请各自的好友和移除普通成员。群主也可移除管理员。邀请成功即加入，只能访问本次加入后的群消息。移除会撤销服务端访问，旧成员行继续用于关联历史消息。

会话按最后一条已提交消息排序。可见消息推动读游标，未读数排除自己发送的消息。私聊显示对方是否已读，群聊显示读过自己消息的人数。发送失败可沿用原消息 ID 重试。新消息支持基础 Markdown，M2 的既有消息保持纯文本。引用预览按查看者权限显示。

![FlockAI 私聊工作区，使用本地验收数据](./docs/images/m2-workspace.jpg)

| 方法和路径                                          | 用途                                                                                  |
| --------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `GET /api/v1/users?query=`                          | 登录后搜索联系人，返回 Actor ID 和显示名                                              |
| `GET /api/v1/friendships`                           | 查看好友和申请，支持 `afterId` 与 `limit`                                             |
| `POST /api/v1/friendships`                          | 提交 `actorId` 发起申请                                                               |
| `PATCH /api/v1/friendships/:id`                     | 由收件人接受或拒绝                                                                    |
| `GET /api/v1/conversations?scope=all`               | 查看可访问的私聊与群聊，用 `cursor` 分页。省略 `scope` 兼容 M2 私聊列表               |
| `POST /api/v1/conversations`                        | 提交 `peerActorId` 发起私聊，或提交 `type: group`、`title` 和 `peerActorIds` 创建群聊 |
| `GET /api/v1/conversations/:id`                     | 查看会话信息、有效成员和读游标                                                        |
| `POST /api/v1/conversations/:id/members`            | 邀请好友加入群聊                                                                      |
| `PATCH /api/v1/conversations/:id/members/:actorId`  | 群主任免管理员                                                                        |
| `DELETE /api/v1/conversations/:id/members/:actorId` | 按角色权限移除成员                                                                    |
| `GET /api/v1/conversations/:id/messages`            | `beforeSeq` 翻阅历史，`afterSeq` 补拉可见消息                                         |
| `POST /api/v1/conversations/:id/messages`           | 提交 `text`、`clientMessageId`，可附 `format` 和 `replyToMessageId`                   |
| `POST /api/v1/conversations/:id/read`               | 提交可见的消息序号 `seq`                                                              |
| `WS /api/v1/ws`                                     | 使用会话 Cookie 和 `APP_ORIGIN` 握手，支持 `subscribe`、`unsubscribe`、`ping`         |

M3 Web 在连接就绪后发送带 `group-im` 能力的 `hello`，接收成员更新、撤权和已读通知。消息 `seq` 使用十进制字符串。重连按当前成员版本恢复订阅并通过 HTTP 补拉。运行一个 Hono 进程处理 outbox。HTTPS 部署时由同源代理将 `/api/v1/ws` 的 WSS 升级转发至 Hono。[群成员授权设计](./docs/adr/0002-m3-group-visibility.md)

## 自托管（M7 目标）

计划提供单机 Docker Compose 方式，包含 Web、Server、Worker、PostgreSQL、Redis 及对象存储。正式部署之前需要：

1. 复制配置示例并生成正确的服务端凭据。
2. 配置持久卷、备份、恢复与受审查的数据库迁移。
3. 配置 HTTPS/WSS、访问来源、资源配额和安全边界。
4. 确认健康检查与多用户/AI 聊天测试通过。
5. 根据实测部署文档执行升级。

没有端到端加密并不意味着可以公开消息数据；FlockAI 计划实施资源级授权、传输加密、私有附件和最小化 AI 上下文传输。

当前阶段不提供声称已验证的生产部署命令或镜像地址。

## 路线图

| 里程碑 | 目标                   |
| ------ | ---------------------- |
| M0–M1  | 工程基础、用户与认证   |
| M2–M3  | 真人即时通信           |
| M4–M5  | Agent Harness、AI 私聊 |
| M6     | 人机群体协作           |
| M7     | 开源 MVP 发布          |

详见 [ROADMAP.md](./ROADMAP.md)。里程碑目标 16 周，保守个人开发周期 20–24 周；版本均为规划，不代表已发布。

## 贡献

欢迎讨论产品、架构、安全及实现方案。项目开发以 [AGENTS.md](./AGENTS.md) 为工程规范，建议：

1. 选择 ROADMAP 中的任务或先提交问题说明。
2. 确认范围、测试方式与验收标准。
3. 小步实现，补齐测试及受影响文档。
4. 使用 Conventional Commits 风格的提交信息。
5. 不提交密钥、私聊记录、构建产物或未授权的第三方资产。

正式贡献指南及 PR 流程在发布前补全。重大设计、数据迁移、权限及许可证变更先由维护者确认。

## 安全

如果发现权限绕过、数据泄露或密钥暴露等漏洞，请避免在公开 issue 中披露可利用细节。专用安全报告渠道与 SECURITY.md 将在 M7 前建立；在此之前应通过维护者认可的私密渠道联系。

AI Agent 默认使用最小权限。模型提示词不能授予权限；工具调用、消息订阅和文件访问必须由服务器验证。

## 许可证

拟采用 Apache-2.0。最终以维护者确认后的正式 LICENSE 文件为准；在该文件正式建立之前，不应将本 README 视为授予开源许可。依赖及第三方材料的许可须独立核查。
