# FlockAI

**Open-source AI Native Messenger**

Where humans and AI flock together.

让人与 AI 在同一个空间中交流、协作和完成任务。

[工程规范](./AGENTS.md) · [开发路线](./ROADMAP.md)

## 项目介绍

FlockAI 是一个面向个人和团队的自托管、拟开源 AI 原生即时通信平台，产品形态锚定为 **「WhatsApp 级即时通信基本功 + Grok Bot 式智能体体验」**：真人私聊、群聊和智能体共用同一套会话、成员、消息与权限模型，让智能体像真正的团队成员一样参与讨论、调用工具并共享结果。

产品方向以 WhatsApp 的即时通信体验和 Grok Bot 的原生 AI 成员体验为核心，在人机同群协作的信息架构上参考 Teamily AI 的理念，但 FlockAI 独立设计视觉、代码、品牌与数据协议，不隶属于或复制 WhatsApp、Grok Bot、Teamily AI。当前体验与对标的差距核对见 [产品体验差距报告](./docs/product-experience-audit.md)。

> **当前状态（2026-12-29）**：M7.5 会话基本功已完成；**M7.6（目标 v0.4.1）全部任务项 `MS6-00`～`MS6-07` 已完成本地实现与全量测试**。功能包括：BYOK 模型与密钥中心（`openai-responses` / `openai-chat` / `anthropic-messages` 三种协议，AES-256-GCM 加密存库、归属隔离与 SSRF 防护）、独立「智能体」一级页与 5 个原创中文模板秒建（幂等、零隐藏模型调用的预置欢迎语、快捷任务）、Bot 外观与技能卡（8 造型 × 10 色板最少使用分配，技能绝不放大工具权限）、「快速回答 / 智能协作」三层预算防线、正在输入状态与隐私开关、群头像与群权限策略与共享媒体面板（链接仅文本域名展示、不抓外链）、完整设置中心（模型与密钥、通知与声音、隐私数据说明、账号安全会话管理、中英文即时切换等 9 个真实分区），以及 WhatsApp 风格绿气泡/涂鸦壁纸与全套弹性动画。当前全量本地单测 **67 项**、集成 **89 项**、Playwright E2E **21 项**全部通过。M7.7 已完成（MS7-01～MS7-04）：**MS7-01 主智能体「小福」已完成**（每用户终身唯一主 Bot、首次进入幂等自动创建并一次性置顶、预置欢迎语零模型调用、可像普通 Bot 改名换头像、停用不自动复活且可手动重新启用、固定管家边界提示不可被自定义段覆盖），设计见 [ADR 0011](./docs/adr/0011-primary-bot-lifecycle-and-identity.md)。**MS7-03 提案确认闭环也已完成**：小福在本人私聊里提出建 Bot 建议后，回复下方出现提案卡（造型色板预览、职责、模型、模板标识、可展开人设与拟开启工具清单），可「确认创建」「调整后再建」或「忽略」；确认后新建的是归本人所有的普通平级 Bot（主 Bot 无管理特权），首条任务建议只填进输入框草稿，由用户自己点发送才会真正发起对话。**MS7-04 无模型降级也已完成**：服务端没有可用模型时，主 Bot 私聊会给出确定性中文引导卡（说明尚未配置模型、指引前往「设置 → 模型与密钥」、内置模板一键创建、手动创建入口），输入框禁用并提示原因；用户不依赖 LLM 也能先创建自己的智能体，等模型就绪后再逐个补齐。架构决策见 [ADR 0008](./docs/adr/0008-model-connections-byok-and-protocols.md)、[ADR 0009](./docs/adr/0009-group-collaboration-permissions-and-shared-media.md)、[ADR 0010](./docs/adr/0010-bot-profiles-skills-templates-and-rakazo-boundary.md)、[ADR 0011](./docs/adr/0011-primary-bot-lifecycle-and-identity.md)、[ADR 0012](./docs/adr/0012-propose-agent-proposal-boundary.md) 与 [ADR 0013](./docs/adr/0013-m7-7-primary-bot-and-proposal-summary.md)。维护者决定**暂不添加正式 `LICENSE`**（现阶段不授予开源许可），正式 `v0.4.1` 发布仍待维护者视觉评审、许可证决定与发布审批后执行（未打标签、未公开发布）。

## 产品目标

| 能力             | 说明                                                                                                                                   | 目标版本 |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 即时通信         | 好友、私聊、群聊、实时消息、未读及历史                                                                                                 | v0.1.0   |
| AI 私聊          | Agent 配置、多模型、流式输出、工具调用                                                                                                 | v0.2.0   |
| AI 群协作        | 群组中的真人与 Agent、@Agent、共享回复                                                                                                 | v0.3.0   |
| 图片与文件       | 私有对象存储、授权附件（M7 已实现）                                                                                                    | v0.4.0   |
| 自托管           | Docker Compose、迁移、配置与部署指南（M7 已实现）                                                                                      | v0.4.0   |
| 会话基本功与视觉 | 消息摘要、置顶/免打扰、回应、撤回、转发、灯箱、消息搜索、系统消息、原创视觉、全站中文统一（**M7.5 已实现并本地验证**，视觉评审后发布） | v0.4.0   |
| 智能体体验深化   | 独立智能体中心与模板、模式档位、typing、群共享媒体与权限细分、完整设置与多语言（M7.6 待实现）                                          | v0.4.1   |
| 原生客户端       | Tauri / Expo                                                                                                                           | 后续候选 |

第一版（含 v0.4.x）不包含音视频、语音录制、公开社区动态广场、积分/付费套餐、端到端加密、无人监督的自主多 Agent 调度、企业 SSO 或计费。Agent 默认只在会话授权范围内处理必要上下文及允许的工具。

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
| 附件                 | S3 兼容存储 / RustFS                               |
| 测试                 | bun:test、Playwright                               |
| 部署                 | Docker Compose                                     |

M0 固定 Bun 1.4.5、Next.js 16.5.3、Hono 5.0.6、Drizzle ORM 0.45.4 和 PostgreSQL 18.7。M1 使用 Better Auth 1.7.32 和 Playwright 1.66.1。M4 使用 Vercel AI SDK 7.1.21、BullMQ 6.9.3、ioredis 6.2.0 和 Redis 7.4.9。M7 使用 RustFS 1.1.0 与 Caddy 2.10.2（`caddy:2.10.2-alpine`），附件 S3 操作直接使用 Bun 1.4.5 内置的 `Bun.S3Client`，未新增第三方 S3 npm 依赖。应用依赖由 `bun.lock` 锁定，依赖许可证审查见 [docs/license-audit.md](./docs/license-audit.md)。

## 架构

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
    Server -->|"Presigned URL signing & ACL check"| Files[("RustFS (S3)")]
    Web -->|"Direct PUT upload / authorized download redirect"| Files
```

实现采用模块化单体与独立任务 Worker。PostgreSQL 持久化会话、消息和运行状态；Redis 支持队列和跨进程分发；WebSocket 推送实时事件。真人消息与 Agent 消息共享统一的身份和消息协议，群成员收到同一次 AI 执行的结果。附件字节由浏览器直接上传到 RustFS 预签名 URL（不经 Next/Hono 中转大文件），下载先经 Hono 校验会话权限再 302 跳转到短期预签名 URL。

## 当前项目结构

```text
apps/web            Next.js Web、账户页面和 IM 工作区
apps/server         Hono API、认证、WebSocket、附件签名/校验与 IM outbox 投递
apps/worker         独立 Agent 队列消费和 Harness outbox 投递
packages/agent      模型适配、流式执行、上下文与预算
packages/tools      工具契约与注册表、确认/allowlist 策略、MCP allowlist 与 SSRF 网络守卫
packages/auth       Better Auth 服务端配置
packages/database   Drizzle schema、迁移和用户身份查询
packages/im         好友、会话权限和消息协议映射
packages/protocol   REST 与 WebSocket 的共享 Zod 契约
packages/sdk        浏览器 IM API、事件连接和消息合并
tests               独立 PostgreSQL/Redis/RustFS 集成测试和 Playwright E2E
compose.prod.yaml   完整自托管编排（含 Caddy HTTPS、一次性迁移和初始化服务）
docker/             Server/Worker/Web/Caddy 非 root Dockerfile、Caddyfile 与本地 HTTPS 覆盖
scripts/            backup.sh 与 restore.sh 备份和恢复演练脚本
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
docker compose up -d --wait postgres redis rustfs
bun run db:migrate
bun run storage:init
bun run dev
```

从首页进入注册或登录，登录后可进入工作区和个人资料页。登录、资料与私聊 HTTP 请求使用与 Web 相同的浏览器来源，由 Next.js 转发给 Hono。打开 [Web 健康检查页](http://127.0.0.1:3000/)。页面会从浏览器请求 [API 存活端点](http://127.0.0.1:3001/api/v1/healthz)，并允许重新检查或在失败后重试。用 `127.0.0.1` 访问默认 Web 地址，使浏览器来源匹配 `APP_ORIGIN`。

```bash
curl -fsS http://127.0.0.1:3001/api/v1/healthz
curl -fsS http://127.0.0.1:3001/api/v1/readyz
```

`healthz` 返回 `{"status":"ok"}`，表示 API 进程可响应。`readyz` 在 PostgreSQL 可用且当前认证、IM、附件数据表存在，并且配置了 S3/RustFS 时桶可访问（HEAD 桶检查），才返回 `{"status":"ready"}`，否则返回 HTTP 503。首份迁移创建 `flockai` schema，M1 迁移增加认证表与人类身份表，M2 迁移增加会话、成员、消息和 outbox，M3 增加好友关系、群成员权限、读游标和引用。M4 增加独立的 Harness 数据表，M5 补齐 Agent actor 与私聊运行关联，M6 增加结构化提及表和 run 的 Agent 成员版本、工具确认快照列，M7 增加私有 `attachments` 表。Drizzle 将执行记录写入 `drizzle.__drizzle_migrations`。在同一数据库重复执行迁移只会应用尚未执行的版本。

前台按 Ctrl+C 停止 Web 和 API，再运行 `docker compose stop postgres` 停止开发数据库，数据保存在命名卷中。若端口冲突，调整下表中对应配置。改 PostgreSQL 端口时同步修改 `DATABASE_URL`。

### 环境变量

| 变量                                                       | 默认值或要求                                          | 用途                                                                                                                                |
| ---------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`                                        | 首次启动前设置                                        | Compose 初始化开发数据库所用密码。已有卷沿用初始化时的密码                                                                          |
| `POSTGRES_PORT`                                            | `55432`                                               | 主机回环地址上的 PostgreSQL 端口                                                                                                    |
| `DATABASE_URL`                                             | 必填                                                  | API 就绪检查和迁移使用的服务端连接串                                                                                                |
| `PORT`                                                     | `3000`                                                | Web 端口，修改后同步更新 `APP_ORIGIN`                                                                                               |
| `APP_ORIGIN`                                               | `http://127.0.0.1:3000`                               | Hono 允许的单个 Web 来源                                                                                                            |
| `SERVER_PORT`                                              | `3001`                                                | API 端口，修改后同步更新公开 API 和 WebSocket 地址                                                                                  |
| `BETTER_AUTH_URL`                                          | 默认沿用 `APP_ORIGIN`                                 | 浏览器可访问的认证来源，必须与 `APP_ORIGIN` 一致                                                                                    |
| `BETTER_AUTH_SECRET`                                       | 必填                                                  | 服务端认证密钥，至少 32 个字符                                                                                                      |
| `INTERNAL_API_ORIGIN`                                      | `http://127.0.0.1:<SERVER_PORT>`                      | Web 转发 HTTP 请求使用的 API 地址，构建和运行时保持一致                                                                             |
| `AUTH_RATE_WINDOW_SECONDS`                                 | `60`                                                  | 注册和登录限流时长                                                                                                                  |
| `AUTH_SIGN_UP_LIMIT`、`AUTH_SIGN_IN_LIMIT`                 | `10`、`20`                                            | 每个 API 进程在窗口内允许的注册和登录请求数                                                                                         |
| `NEXT_PUBLIC_API_ORIGIN`                                   | `http://127.0.0.1:3001`                               | 浏览器访问的公开 API 地址，生产构建时写入 Web 构建产物                                                                              |
| `NEXT_PUBLIC_WS_ORIGIN`                                    | HTTP 页面沿用公开 API 地址，HTTPS 页面使用同源 WSS    | 浏览器使用的 WebSocket 来源，构建时注入                                                                                             |
| `IM_PAGE_SIZE`                                             | `30`                                                  | 会话和消息的默认分页大小，单页最多 100 条                                                                                           |
| `IM_MESSAGE_LENGTH`、`IM_WRITES_PER_MINUTE`                | `4000`、`120`                                         | 正文长度上限以及单个 Actor 每分钟可发起的私聊和发送请求总数                                                                         |
| `IM_RECALL_WINDOW_HOURS`                                   | `72`                                                  | 消息发送者撤回自己的时间窗口（小时，1–720）；群主/管理员撤回他人消息不受此时限                                                      |
| `IM_SOCKETS_PER_ACTOR`、`IM_MAX_SOCKETS`                   | `8`、`256`                                            | 单个 Actor 和单个 API 进程的 WebSocket 连接上限                                                                                     |
| `AGENT_MODELS`                                             | `[]`（平台默认模型目录）                              | 平台公共模型清单 JSON，条目可选 `apiProtocol` 与 `baseUrl`；在 Worker 配置对应供应商 Key；为空时用户仍可用自己的模型连接创建智能体  |
| `MODEL_CREDENTIALS_SECRET`                                 | 无默认（不设置则禁用连接写入）                        | MS6-00 用户模型密钥 AES-256-GCM 加密主密钥（≥16 字符，`openssl rand -hex 32` 生成），server 与 worker 必须一致；换钥需重录/迁移密文 |
| `MODEL_ALLOW_PRIVATE_BASE_URL`                             | `false`                                               | 是否允许私网/本机 HTTP 模型接口（如本地 Ollama）；云元数据地址始终拒绝，生产默认保持 `false`                                        |
| `S3_ENDPOINT`                                              | 本地示例 `http://127.0.0.1:59000`（未设置则关闭附件） | 服务端内网访问 RustFS/S3 的地址。若启用需同时配置桶与密钥，部分配置会拒绝启动                                                       |
| `S3_PUBLIC_ENDPOINT`                                       | 默认沿用 `S3_ENDPOINT`                                | 浏览器可达的存储来源，用于生成预签名 URL（HTTPS 部署时由 Caddy 反代到内部 RustFS）                                                  |
| `S3_BUCKET`                                                | 启用 S3 时必填（如 `flockai-dev-uploads`）            | 私有对象桶名；服务端启动和 `storage:init` 会幂等建桶并写入 `APP_ORIGIN` 桶 CORS                                                     |
| `S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY`                 | 本地 Compose 默认 `rustfsdev` / `rustfsdevsecret`     | S3/RustFS 凭据；生产必须换成非默认强随机值，且不要与本地默认相同                                                                    |
| `S3_PORT`                                                  | `59000`                                               | 本地 Compose 的 RustFS 映射到宿主机回环地址的端口                                                                                   |
| `ATTACHMENT_MAX_BYTES`                                     | `10485760`（10 MiB）                                  | 单文件大小上限（允许 1 KiB–50 MiB），申请与完成阶段双重校验                                                                         |
| `ATTACHMENT_MAX_PER_MESSAGE`                               | `4`                                                   | 每条消息附件数上限（服务端允许 1–10，协议上限 10；Web 界面固定为 4）                                                                |
| `S3_UPLOAD_URL_TTL_SECONDS`、`S3_DOWNLOAD_URL_TTL_SECONDS` | `300`、`60`                                           | 预签名上传与下载 URL 有效期（秒），默认分别 5 分钟与 1 分钟                                                                         |
| `ATTACHMENT_DOWNLOADS_PER_MINUTE`                          | `600`                                                 | 单 Actor 每分钟附件下载授权请求上限                                                                                                 |

`.env` 仅在本机保存，服务端凭据不得放到 `NEXT_PUBLIC_*` 变量中。开发环境服务绑定主机回环地址。生产模式要求 HTTPS。注册与登录按端点在单个 API 进程内共享限流额度，客户端提交的转发 IP 头不参与限流。M1 支持修改显示名，邮件验证与找回密码仍待安排。

### 常用命令

| 命令                          | 功能                                                      |
| ----------------------------- | --------------------------------------------------------- |
| `bun run dev`                 | 同时启动 Web 和 API                                       |
| `bun run dev:worker`          | 独立启动 Harness Worker                                   |
| `bun run build`               | 构建 Hono API、Worker 和 Next.js Web                      |
| `bun run typecheck`           | 检查所有工作区的 TypeScript                               |
| `bun run lint`                | 执行 Biome lint                                           |
| `bun run format:check`        | 检查 Biome 格式                                           |
| `bun run test`                | 单元测试（API、协议、工具策略/SSRF、Agent 上下文、SDK）   |
| `bun run test:integration`    | 使用独立 PostgreSQL 和 Redis 验证 IM、AI 私聊与群协作     |
| `bun run test:e2e`            | 使用 Chromium 验证认证、真人聊天、AI 私聊和群协作         |
| `bun run db:generate`         | 从 Drizzle schema 生成 SQL 迁移和快照                     |
| `bun run db:migrate`          | 将已审查的迁移应用到配置的数据库                          |
| `bun run storage:init`        | 幂等创建 S3 桶并配置 `APP_ORIGIN` 桶级 CORS               |
| `bun run attachments:cleanup` | 清理超过 TTL（默认 24h）且未绑定消息的暂存附件对象        |
| `bun run smoke:deployment`    | 对已部署实例执行健康/私聊/群聊/附件冒烟验收（见下方说明） |

### 本地验收环境

下面的命令使用独立 Compose 项目和数据库。首次启动该测试项目时执行 `createdb`。验收结束后可用 `docker compose -p flockai-local-test stop postgres redis` 停止容器。

```bash
export POSTGRES_PASSWORD=flockai-test-only POSTGRES_PORT=55433 REDIS_PORT=56381 S3_PORT=59001
docker compose -p flockai-local-test up -d --wait postgres redis rustfs
docker compose -p flockai-local-test exec -T postgres createdb -U flockai flockai_test
export TEST_DATABASE_URL="postgresql://flockai:${POSTGRES_PASSWORD}@127.0.0.1:55433/flockai_test"
export TEST_REDIS_URL="redis://127.0.0.1:56381"
export TEST_S3_ENDPOINT="http://127.0.0.1:59001"
DATABASE_URL="$TEST_DATABASE_URL" bun run db:migrate
bun run test:integration
bun --bun playwright install chromium
bun run test:e2e
```

集成与 E2E 脚本要求 `TEST_DATABASE_URL` 是回环地址上的 `flockai_test` 数据库。集成测试和 AI/群协作 E2E 还需要独立的回环 `TEST_REDIS_URL`。集成测试会短暂停止该 Redis 实例处理命令以验证恢复。Playwright 临时使用 Web 端口 3300 和 API 端口 3301。运行前停掉同一工作目录中的其他 Next.js 开发进程。由于 E2E 在测试进程内为不同用例注入不同 mock 模型并共享测试库 `agent_runs` outbox，Playwright 配置 `workers: 1` 串行执行用例。

若隔离 RustFS 使用了非默认密钥或不同端口，另设置 `TEST_S3_ACCESS_KEY_ID` 和 `TEST_S3_SECRET_ACCESS_KEY`（默认与 Compose 的 `rustfsdev` / `rustfsdevsecret` 一致）。集成测试的附件用例会拒绝非回环地址的 `TEST_S3_ENDPOINT`，且每次运行使用独立的随机桶名互不污染。验收结果见 [M5 进度](./ROADMAP.md#9-m5--ai-私聊w10)、[M6 进度](./ROADMAP.md#10-m6--人机群协作w1113) 与 [M7 进度](./ROADMAP.md#11-m7--开源-mvp-发布w1416)。

### AI 私聊

模型有两种配置方式（也可同时使用）：

1. **界面自助配置（MS6-00 新增，推荐用户直接使用）**：进入「设置 → 模型与密钥」，点击「添加模型连接」，选择接口协议并填写接口地址、密钥与默认模型，点「测试并保存」。支持三种接口协议：

| 接口协议（`apiProtocol`） | 请求路径                                                         | 适用服务                                                                         | 鉴权头                           |
| ------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------- |
| `openai-responses`        | `{baseUrl}/responses`                                            | OpenAI Responses API（OpenAI 官方默认）                                          | `Authorization: Bearer`          |
| `openai-chat`             | `{baseUrl}/chat/completions`                                     | OpenAI Chat 兼容服务（DeepSeek、OpenRouter、通义兼容模式、本地 Ollama `/v1` 等） | `Authorization: Bearer`          |
| `anthropic-messages`      | `{baseUrl}/messages`（默认 Base URL 含 `/v1` 即 `/v1/messages`） | Anthropic Messages API                                                           | `x-api-key`、`anthropic-version` |

> 小贴士：DeepSeek 等服务的可用模型标识会更新，填写时以「测试连接」返回的模型列表为准（表单已提供候选下拉；例如 DeepSeek 当前返回 `deepseek-flash`、`deepseek-v4-pro`）。

密钥由服务端用标准库 `AES-256-GCM` 加密后落库（主密钥 `MODEL_CREDENTIALS_SECRET` 未配置时拒绝保存并提示中文错误码），界面与接口只返回 `••••` 后四位掩码，run 快照不含密钥明文。连接仅创建者本人可绑定和执行；默认只允许公网 HTTPS 接口地址（拦截云元数据地址），本地 Ollama 等私网 HTTP 端点需管理员显式设 `MODEL_ALLOW_PRIVATE_BASE_URL=true`。连接被启用中的智能体引用时不能直接删除；停用连接后其智能体运行会以「模型连接已失效或密钥不可用」失败。
2. **平台默认模型（`.env` `AGENT_MODELS`）**：由部署管理员在 `.env` 配置 `provider`/`model` JSON 数组（可选 `apiProtocol`、`baseUrl`），并在 Worker 配置对应 `OPENAI_API_KEY` 或 `ANTHROPIC_API_KEY`（`openai-compatible` 目录条目读 `OPENAI_COMPATIBLE_API_KEY` 或 `OPENAI_API_KEY`）。

当平台模型和本人已启用模型连接都为空时，新建智能体按钮会禁用并显示「前往模型与密钥设置」入口。实际调用会把当前会话授权范围内的有限文本发送给所选模型服务，并消耗对应额度。

启动 PostgreSQL 和 Redis，应用迁移并运行 `bun run dev`。在另一个终端运行 `bun run dev:worker`。在工作区选择「新建会话 → 智能体私聊」，配置名称、头像、人设、模型和可选的只读文本统计工具，然后开始私聊。

生成中的回复可以取消。失败后可以在原触发消息下重试，刷新或重连会恢复快照或已落库的最终回复。归档保留智能体身份和消息历史，停止发起新的生成。智能体私聊仅对智能体所有者开放。

| 方法与路径                                   | 用途                                                                |
| -------------------------------------------- | ------------------------------------------------------------------- |
| `GET/POST /api/v1/agents`                    | 查询自己的 Agent 和可选模型，或创建 Agent                           |
| `GET/PATCH/DELETE /api/v1/agents/:id`        | 读取、编辑或归档自己的智能体                                        |
| `GET/POST /api/v1/model-connections`         | 查询本人模型连接（掩码）/ 新增加密连接                              |
| `PATCH/DELETE /api/v1/model-connections/:id` | 更新本人模型连接（Key 留空不改）/ 删除被引用保护后的连接            |
| `POST /api/v1/model-connections/test`        | 测试连接（支持未保存参数或已存 `connectionId`，验证接口鉴权与协议） |
| `GET /api/v1/agent-templates`                | 内置中文智能体模板列表（含版本与产出示例）                          |
| `POST /api/v1/agent-templates/from-template` | 幂等秒建模板智能体并写入预置欢迎消息                                |
| `POST /api/v1/conversations`                 | 用 Agent 的 `peerActorId` 创建或打开私聊                            |
| `GET /api/v1/conversations/:id/agent-runs`   | 获取有权查看的近期运行状态和快照                                    |
| `GET /api/v1/agent-runs/:id`                 | 获取单次运行状态、快照和工具摘要                                    |
| `POST /api/v1/agent-runs/:id/cancel`         | 取消排队或正在执行的 run                                            |
| `POST /api/v1/agent-runs/:id/retry`          | 为失败 run 创建关联尝试                                             |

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

### 图片与文件附件

工作区消息输入框左侧的回形针按钮可选择最多 4 个文件（单文件默认不超过 10 MiB）。支持 PNG、JPEG、WebP、GIF 图片、PDF 和纯文本（`.txt` / `.md` 按 `text/plain` 处理）。附件卡片在输入框中显示上传校验进度、本地缩略图（图片）与文件名；全部就绪后才能发送，失败项可移除或重传。发送时可不填文字（纯附件消息）或附带 Markdown 说明；发送失败重试沿用同一 `clientMessageId` 与附件列表。

后端安全约束：

- 浏览器先把元数据提交给 `POST /api/v1/attachments/upload`（Origin + 登录 + 限流），拿到 5 分钟有效期的预签名 PUT URL 后直接上传到 RustFS；随后调用 `POST /api/v1/attachments/:id/complete` 让服务端核对 `stat` 实际对象大小与魔数/UTF-8 内容。**不信任浏览器上报的 MIME 与大小**：伪装成图片的 HTML/脚本、二进制伪装成文本、声明小实际 PUT 超大都会被拒绝，并在拒绝时从桶中删除对象。
- 文件在 RustFS 中保持私有，桶 CORS 仅允许当前 `APP_ORIGIN` 上传。消息只有在事务内成功绑定附件 ID 后才写入消息时间轴，附件只能由上传者本人绑定一次到一条消息。
- 下载走 `GET /api/v1/attachments/:id/download`：服务端复核当前会话有效成员身份与消息 `seq > visibleAfterSeq`（入群前历史或离群期间消息不可见；被移除成员立即失效）后返回 302 跳转到默认 60 秒有效的预签名 URL。上传者本人也可在未发送前下载自己已就绪的文件。非成员、越界成员或被移除成员统一得到 404，不暴露对象是否存在。
- 下载 URL 带签名的 `response-content-type` 覆盖：图片按服务端验证过的图片 MIME 显示；非图片（包括 PDF 和文本）一律以 `application/octet-stream` 触发下载而非浏览器内联执行。API 同时返回 `X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store` 和 `Referrer-Policy: no-referrer`。
- 附件文件字节**不会发送给模型**：AI 只收到授权范围内的文本上下文（纯附件消息以 `[附件消息]` 占位）。聊天中的图片预览使用原生 `<img>`，不经过公开的 `next/image` 优化器，因此私有权限每次都由服务端校验。
- 未绑定到消息的暂存上传超过 `ATTACHMENT_ORPHAN_TTL_HOURS`（默认 24 小时）可通过 `bun run attachments:cleanup` 清理（先删对象存储成功再删数据库行）。已发送的附件随消息保留（MVP 暂不提供用户侧删除消息功能）。详见 [ADR 0006](./docs/adr/0006-m7-attachments-and-deployment.md)。

| 方法与路径                                | 用途                                                                                      |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| `POST /api/v1/attachments/upload`         | 申请上传，提交 `fileName`、`contentType`、`sizeBytes`，返回 `id` 与预签名 PUT `uploadUrl` |
| `POST /api/v1/attachments/:id/complete`   | 校验对象大小与真实内容类型，成功后返回 AttachmentInfo                                     |
| `GET /api/v1/attachments/:id/download`    | 会话权限复核后 302 跳转到短期下载 URL；`?download=1` 强制二进制下载                       |
| `POST /api/v1/conversations/:id/messages` | 消息入参额外接受可选 `attachmentIds`（最多 4 个已就绪且本人拥有的附件）                   |

（当前 M7.6 新版视觉实拍截图见下文；`./docs/images/m7-5-*.jpg` 与早期附件截图为历史记录。）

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

![M2 版本私聊工作区截图（历史版本记录，非最新界面设计目标）](./docs/images/m2-workspace.jpg)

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

## 会话与智能体体验（M7.5 + M7.6）

会话工作区与智能体体验已完成 M7.5 基本功打磨与 M7.6 全部深化项：

- **会话列表**：每行显示最后一条可见消息摘要（图片显示 `[图片]`、文件显示文件名、撤回显示「消息已撤回」，群消息带发言人前缀）、24 小时中文时间（今天 `HH:mm`、昨天 `昨天`、一周内周几、更早 `YYYY/M/D`）、未读角标、免打扰/置顶图标、草稿前缀与 `@我` 提示。支持置顶分组、归档折叠区，右键会话项可置顶/标未读/免打扰/归档（这些偏好只作用于你自己的账号，不改变 `lastReadSeq` 单调前进约束）。搜索框同时过滤已加载会话并在下方展示全局匹配消息，点击结果跳转会话并定位高亮。
- **消息互动**：悬停消息显示操作条（表情回应、回复、`⋯` 菜单；移动端显示小 `⋯` 按钮），支持白名单表情回应聚合胶囊与实时同步（成员看到的是同一份数量，是否自己点过按各自账号计算）；撤回（本人 72h 内或群主/管理员）后所有人看到「此消息已撤回」，关联附件下载同时失效；转发通过服务端在目标会话创建独立附件副本（可设部分失败明细），支持多选批量转发/撤回。引用块可点击跳转高亮，图片在应用内灯箱预览（Esc/方向键/原图下载）。
- **搜索与通知**：聊天头部「搜索会话内消息」与侧栏全局搜索走参数化 `ILIKE`（转义通配符、排除撤回、严格限制可见范围），点击结果定位上下文。建群、邀请/移除成员与群名/公告修改在独立 `group_notices` 表中以时间轴居中胶囊展示，**不改变 `messages.seq` 和入群可见边界**。
- **输入与群组**：输入框支持粘贴图片/文件与拖拽文件、表情分类/中文关键词搜索、键盘可操作的 @提及列表（删除正文 `@名字` 或 chip 双向同步，不再误触发智能体）。群名称与群公告可由群主/管理员编辑；成员面板按智能体与真人分组并可搜索。
- **WhatsApp 风视觉与丰富动画（2026-12-29 视觉焕新）**：WhatsApp 风格绿色令牌（`#008069`/`#00a884`）、浅绿己方气泡（`#d9fdd3`，深色 `#005c4b`）、暖米灰涂鸦壁纸、灰白栏背景、亮绿未读角标与蓝色已读双勾；原创纸飞机发送图标、圆形飞鸟气泡 Logo 与圆润线性图标；内置气泡弹簧入场、回应胶囊弹跳、菜单/表情面板弹性弹出、引用高亮光环、灯箱缩放、typing 三点跳动气泡、未读/双勾弹跳、详情抽屉滑入与纸飞机悬停微动效（均兼容 `prefers-reduced-motion`）。全站术语统一为「智能体」「成员 ID」「文字格式」，文案集中在 `apps/web/src/lib/i18n/`（`zh-cn-data.ts` 中文源 + `en.ts` 英文包 + `zh-cn.ts` 导出）并有零硬编码检查。
- **主 Bot 专属 `propose_agent` 提案工具（MS7-02）**：小福在与拥有者本人的一对一私聊（非群聊、非他人会话、非快速档位）中可调用 harness 专属 `propose_agent` 工具，只写入 `agent_proposals` 待确认提案（24 小时过期、`(sourceRunId, proposalHash)` 幂等去重），绝不直接建 Bot 或启动新 run。工具参数严格限制长度，`model`/`modelConnectionId` 必须命中平台 `AGENT_MODELS` 或本人已启用连接并保存解析后的 `apiProtocol`，`toolNames` 仅允许 `text_stats` 白名单；`propose_agent` 本身不进入普通工具授权表，并在入队、Worker 装配和 `startTool`/落库多层实时复核身份。设计见 [ADR 0012](./docs/adr/0012-propose-agent-proposal-boundary.md)。
- **提案确认建 Bot 与首任务草稿（MS7-03）**：主 Bot 的待确认提案挂载在其回复消息下方，卡片展示自动分配的原创造型与色板头像预览、名称、职责、模型中文标签、基于模板标识、可展开的人设摘要与「拟开启工具」勾选清单（默认仅安全只读项，未授权工具不可选），提供「确认创建」「调整后再建」「忽略」三个真实可用按钮。确认时服务端重新校验模型归属与工具白名单并复用与手动创建完全相同的人类创建事务，新 Bot 恒为普通平级身份（`is_primary=false`，主 Bot 仅作来源展示无管理特权），并发或重复确认只会创建一个 Bot；「调整后再建」把提案预填进既有创建表单，保存后自动关闭提案；「忽略」持久化状态，刷新后不再可操作。创建成功后首条任务建议只写入新 Bot 私聊的输入框草稿，必须由用户点「发送」才会真正发起对话，绝不后台自动消耗模型调用。设计见 [ADR 0012](./docs/adr/0012-propose-agent-proposal-boundary.md) 3.5 节。
- **无模型确定性降级（MS7-04）**：当服务端没有任何可用模型（平台目录为空且没有已启用的模型连接）时，占位模型只表示「这个 Bot 还没有可用模型」，Worker 明确拒绝执行、绝不外发请求。此时主 Bot 私聊给出确定性中文引导卡：说明尚未配置模型、指引前往「设置 → 模型与密钥」、提供内置模板的一键创建与「手动创建智能体」入口，输入框禁用并用中文说明原因。用户因此不必等模型就绪也能先按模板或手动创建自己的智能体，随后再逐个选择模型；一旦拥有者有了可用模型，占位选择会被服务端拒绝，不会静默替换显式选择的模型。设计见 [ADR 0013](./docs/adr/0013-m7-7-primary-bot-and-proposal-summary.md)。
- **主智能体「小福」懒创建与身份约束（MS7-01）**：用户首次进入工作区会自动经幂等 `POST /api/v1/agents/primary/ensure` 拥有主智能体「小福」私聊（默认置顶一次、预置欢迎语和两条快捷引导，不触发隐藏模型调用；`agents.is_primary` 部分唯一索引保证含停用状态在内每用户终身最多一个，停用后不会自动新建或自动复活，可通过一级页或私聊内「重新启用主智能体」按钮经 `POST /api/v1/agents/:id/enable` 手动恢复）。主 Bot 可像普通 Bot 改名、换造型/配色或上传自定义头像；`created_by_agent_id` 仅作来源展示（`ON DELETE SET NULL`），不授予任何管理权限。模型提示由服务端固定管家边界段加用户可编辑补充段组成。
- **完整设置中心与多语言（MS6-06）**：设置中心现有「账号资料 / 模型与密钥 / 通知与声音 / 隐私 / 账号安全 / 外观 / 语言 / 快捷键 / 服务诊断」真实分区。「通知与声音」在用户点击时显式请求浏览器通知权限，开启后收到非当前会话且非免打扰的新消息时发送系统通知并播放 Web Audio 合成提示音，支持测试通知与试听；「隐私」含「显示与发送正在输入状态」开关和未启用端到端加密等 4 项隐私与智能体数据说明；「账号安全」支持修改密码（可同步退出其他会话）和查看/注销其他登录会话，所有会话 token 仅在服务端保留、浏览器只拿到脱敏摘要；「语言」提供「简体中文 / English」即时切换并保存在本设备（刷新后保持），英文包与中文源字典键集合通过公共类型严格对齐。工具卡片状态胶囊、流式光标与失败横幅内嵌重试同步升级。
- **群协作深化与共享媒体面板（MS6-05）**：支持自定义群头像上传与恢复 2×2 默认拼图（列表、聊天头部与详情同步实时更新）；群聊详情分为「成员 / 媒体与文件 / 设置」三标签。媒体与文件按图片（网格缩略图+灯箱预览）、文件（授权下载）、链接（纯文本解析 URL 与域名展示，**不抓取任何外部网页**）分页展示，严格按成员身份与入群 `visibleAfterSeq` 边界过滤并排除已撤回消息。群权限支持配置「谁可邀请成员 / 谁可改群资料」（默认仅群主和管理员，可切为所有成员），仅真人群主/管理员可改策略，智能体角色恒为成员。设计见 [ADR 0009](./docs/adr/0009-group-collaboration-permissions-and-shared-media.md)。
- **正在输入提示（MS6-04）**：真人私聊中对方输入时显示「对方正在输入…」，群聊中按输入人数显示「{name} 正在输入…」或「{name} 等 N 人正在输入」。提示只发给当前已订阅会话的有效成员，服务端按每连接限流，停止输入约 2.5 秒发送清除帧、最多 5 秒无新帧自动消失；「设置 → 隐私」提供「显示与发送正在输入状态」开关（关闭后不发送也不显示，设置保存在本设备）。
- **私聊模式档位（MS6-03）**：智能体私聊输入框上方提供「快速回答 / 智能协作」胶囊选择，偏好按会话保存在本地（刷新保持），每次发送随请求传 `runMode` 枚举并写入 `agent_runs.configuration.runMode` 快照。快速回答在服务端强制 `steps=1, toolCalls=0`（入队 `allowedTools=[]`、Worker 不给模型发工具、数据库 `startTool` 再拦截三层保证），重试也继承该档位；智能协作沿用 Bot 已授权工具与 `AGENT_LIMITS` 预算硬上限，前端无法注入数值预算。
- **智能体资料与详情面板（MS6-02）**：`agents` 新增 `description`（≤120 字）与 `color`（10 色枚举）及自定义头像附件绑定；Bot 默认按最少使用组合分配 8 款原创几何 SVG 造型与 10 组低饱和配色。私聊「会话详情」内的智能体资料抽屉只含「简介」（造型/配色/自定义头像/职责/技能编辑与欢迎语）、「权限与数据」（持久化的文本统计工具授权确认与真实字节上下文预算说明）、「会话偏好」（置顶/免打扰/归档持久化）三个标签；技能作为操作手册共享上下文预算注入提示，绝不授予 `agent_tool_permissions` 之外的工具。
- **智能体一级页与模板秒建（MS6-01）**：左侧导航「智能体」展示「我的智能体」卡片（私聊、拉入群、编辑、归档）与 5 个本地原创中文模板（通用助理、文案润色、代码评审、学习讲解、资料速读摘要）。模板卡支持先预览产出示例再选模型创建；同一用户对同一模板只保留一个未停用的模板智能体（并发重复请求只建一个），重复点击直接「继续私聊」，另可「自定义复制」生成独立副本。创建后智能体私聊自动展示预置欢迎消息（服务端写入普通消息，**不触发隐藏模型调用**）和 3–4 个快捷任务按钮，点任一快捷任务即作为用户本人消息发送并开始正常对话。拉入群聊必须经过数据告知勾选确认。自定义新建默认只填名称、模型与头像，人设与工具权限收在高级折叠区。
- **智能体资料与详情（MS6-02）**：在「智能体 → 编辑」填写职责简介、配置最多三张技能卡，可选择原创几何头像和配色，或上传经附件服务验证的图片。新建时自动分配当前较少使用的组合。私聊右侧详情提供「简介」「权限与数据」「会话偏好」，置顶、免打扰和归档延用会话偏好设置。技能占用运行上下文字节预算，工具授权由服务端单独处理。升级时先运行 `bun run db:migrate` 应用 `0012_ms6_agent_profiles`。模板和技能机制参考 [Rakazo Bot 文档](https://github.com/elie222/rakazo/blob/main/docs/bots-and-chats.md)。
- **设置中心（`/settings`）**：现有 9 个真实分区——账号资料（头像、显示名、成员 ID）、模型与密钥（BYOK 三协议连接管理，`/settings?tab=models` 直达）、通知与声音、隐私（typing 开关与智能体数据说明）、账号安全（改密与脱敏会话管理）、外观（浅/深/跟随系统）、语言（简体中文/English）、快捷键与服务诊断。

![M7.6 浅色模式：WhatsApp 绿气泡、涂鸦壁纸、回应胶囊与引用块](./docs/images/m7-6-workspace-light.jpg)

![M7.6 深色模式：深色侧栏与 #005c4b 己方气泡](./docs/images/m7-6-workspace-dark.jpg)

![M7.6 智能体一级页：我的智能体与 5 个原创中文模板](./docs/images/m7-6-agents-hub.jpg)

![M7.6 移动端 390px：无横向溢出的会话视图](./docs/images/m7-6-mobile.jpg)

![M7.7 主智能体「小福」：置顶私聊、预置欢迎语、快捷引导与主智能体标识](./docs/images/m7-7-primary-chat.jpg)

![M7.7 提案确认卡：小福回复下方的建 Bot 提案（造型预览、模板标识、拟开启工具与确认/调整/忽略）](./docs/images/m7-7-proposal-timeline.jpg)

![M7.7 无模型降级：主 Bot 私聊的确定性中文引导卡、模板一键创建与禁用的输入框](./docs/images/m7-7-no-model-card.jpg)

M7.5 新增/扩展的 HTTP 接口（均要求会话 Cookie，写接口校验 `Origin`）：

| 方法与路径                                                    | 用途                                                                       |
| ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `PATCH /api/v1/conversations/:id/preferences`                 | 设置本人会话偏好 `pinned` / `muted` / `archived` / `markedUnread`          |
| `PATCH /api/v1/conversations/:id`                             | 群主/管理员修改群 `title` 与 `announcement`                                |
| `PUT /api/v1/conversations/:id/messages/:messageId/reactions` | 设置本人表情回应 `{ emoji, active }`（限白名单表情）                       |
| `POST /api/v1/conversations/:id/messages/:messageId/recall`   | 撤回消息（发送者时限内或群主/管理员）                                      |
| `POST /api/v1/conversations/:id/messages/forward`             | 把可见源消息 `messageIds`（1–20 条）转发到目标会话 `:id`（附件克隆新归属） |
| `GET /api/v1/conversations/:id/messages/search?q=`            | 会话内全文搜索（转义通配符、过滤可见范围）                                 |
| `GET /api/v1/search/messages?q=`                              | 跨当前加入会话的全局消息搜索                                               |
| `POST /api/v1/me/avatar`                                      | 绑定 `purpose='avatar'` 且已就绪的图片附件为个人头像                       |

详细权限与边界设计见 [ADR 0007](./docs/adr/0007-m7-5-chat-foundation-and-visual-system.md)。

## 可控记忆与人设历史（M8，待验收）

在自己的智能体私聊打开「会话详情」→「记忆」，可手动添加、编辑、永久删除便签以及切换私聊记忆开关（默认关闭）。智能协作模式可提出新增记忆或修改自身人设的建议，必须由本人确认；「人设历史」允许回滚。群聊不读取私人记忆。人设本身适用于群聊及私聊，不应保存敏感资料。

需要本地审核并应用新增迁移 0016、0017；无新环境变量或新服务。未来向量检索优先考虑 PostgreSQL + pgvector，本阶段不需要向量扩展。详见 [ADR 0014](./docs/adr/0014-owner-controlled-memory-and-persona.md) 与 ROADMAP M8。已在隔离 PostgreSQL/Redis/RustFS 环境通过全量单元、集成与浏览器 E2E 验收，尚未发布。

## 自托管部署（Docker Compose）

M7 提供 `compose.prod.yaml` 完整单机编排：Web（Next standalone）、Server、Worker、PostgreSQL 18.7、Redis 7.4.9（启用密码与 AOF）、RustFS 1.1.0（Apache-2.0）以及 Caddy 2.10.2（自动 ACME HTTPS、反向代理 REST/WS/WSS 与存储域反代）。所有应用镜像与 Caddy 均非 root 运行，内部服务不暴露宿主机端口，一次性 `init` 服务先执行数据库迁移与建桶/CORS，再启动业务服务。

正式域名部署要求两个解析到同一服务器的 DNS 记录（如 `chat.example.com` 与 `storage.example.com`），开放 80/443：

```bash
cat > .env.prod <<ENVEOF
POSTGRES_PASSWORD=$(openssl rand -hex 24)
REDIS_PASSWORD=$(openssl rand -hex 24)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
S3_ACCESS_KEY_ID=flockai-$(openssl rand -hex 8)
S3_SECRET_ACCESS_KEY=$(openssl rand -hex 32)
S3_BUCKET=flockai-uploads
APP_ORIGIN=https://chat.example.com
S3_PUBLIC_ENDPOINT=https://storage.example.com
AGENT_MODELS=[]
ENVEOF
chmod 600 .env.prod
docker compose -p flockai-prod --env-file .env.prod -f compose.prod.yaml up -d --build
docker compose -p flockai-prod --env-file .env.prod -f compose.prod.yaml ps -a
```

无公网域名的本机 HTTPS 演练可叠加 `docker/compose.local.yaml`（回环 `8443`/`8444`，Caddy 本地 CA 证书），命令见运维手册第 4 节。

完整部署、健康检查、备份/恢复演练、孤儿清理、升级与回滚步骤见 [自托管运维手册](./docs/runbooks/deployment.md)：

- 备份脚本 `scripts/backup.sh`（暂停写流量 → 归档 RustFS 卷 → `pg_dump` → SHA-256 清单）与恢复脚本 `scripts/restore.sh`（默认恢复到全新数据库名与新卷名，防止误覆盖线上数据；必须显式 `--yes`）。
- 生产 `server` 必须保持 1 个副本（IM outbox 在线分发面向单进程设计）。数据以明文存储于服务端，无端到端加密；模型上下文会发送给所选模型供应商。AI 数据处理范围在 Agent 私聊与群聊界面均有明示。
- 部署冒烟验收：本地需要项目依赖中的 Playwright，执行 `BASE_URL=https://localhost:8443 SELF_SIGNED_TLS=1 bun run smoke:deployment`（普通 HTTP 实例只需设置 `BASE_URL`）。它会在目标实例注册随机测试账号、发消息和上传附件，**只在隔离/测试实例运行，不要在正式生产实例运行**。

## 路线图

| 里程碑 | 目标                                                    | 状态                     |
| ------ | ------------------------------------------------------- | ------------------------ |
| M0–M1  | 工程基础、用户与认证                                    | 已完成                   |
| M2–M3  | 真人即时通信基础                                        | 已完成                   |
| M4–M5  | Agent Harness、AI 私聊                                  | 已完成                   |
| M6     | 人机群体协作                                            | 已完成                   |
| M7     | 私有附件与自托管底座                                    | 技术完成，发布顺延       |
| M7.5   | WhatsApp 级会话基本功、原创视觉与中文文案统一（v0.4.0） | 本地验收完成，待发布审批 |
| M7.6   | Grok Bot 式智能体中心与群协作深化（v0.4.1）             | 本地完成，待发布审批     |
| M7.7   | 主智能体「小福」与提案确认建 Bot（v0.4.2）              | 本地完成，待发布审批     |

详见 [ROADMAP.md](./ROADMAP.md) 与 [产品体验差距报告](./docs/product-experience-audit.md)。所有版本均为规划，不代表已发布或已授权开源。

## 贡献

完整环境准备、测试矩阵、迁移规范、提交与 PR 流程见 [CONTRIBUTING.md](./CONTRIBUTING.md)，工程约束见 [AGENTS.md](./AGENTS.md)。

1. 选择 ROADMAP 中的任务或先提交问题说明；重大架构、数据、权限、隐私及许可证变更先由维护者确认。
2. 小步实现，补齐测试及受影响文档；使用 Conventional Commits 风格的英文提交信息。
3. 提交前运行受影响模块检查与全量 typecheck、lint、format、test、build，并如实记录未运行的测试。不提交密钥、私聊记录、构建产物、备份或未授权的第三方资产。

## 安全

如果发现权限绕过、数据泄露或密钥暴露等漏洞，请避免在公开 issue 中披露可利用细节，按 [SECURITY.md](./SECURITY.md) 通过 [GitHub 私密安全报告](https://github.com/felixhuang1020/FlockAI/security/advisories/new) 提交（若入口未开启，先开一个不含任何漏洞细节的公开 issue 请求维护者提供私密联系方式）。

AI Agent 默认使用最小权限。模型提示词不能授予权限；工具调用、消息订阅和文件访问必须由服务器验证。

## 许可证

拟采用 Apache-2.0。最终以维护者确认后的正式 `LICENSE` 文件为准；在该文件正式建立之前，不应将本 README 视为授予开源许可。31 个直接依赖与传递依赖、容器镜像、shadcn/ui（MIT，LICENSE 文件已保留在 `components/ui`）及参考材料的审查记录见 [docs/license-audit.md](./docs/license-audit.md)。
