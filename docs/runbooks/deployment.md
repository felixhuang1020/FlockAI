# 自托管部署与运维手册

本文对应 `compose.prod.yaml` 定义的完整部署栈：**Web（Next standalone on Bun）、Server（Hono REST+WS on Bun）、Worker（BullMQ on Bun）、PostgreSQL 18.7、Redis 7.4.9、RustFS 1.1.0 与 Caddy 2.10.2 反向代理**。工程约束见 [AGENTS.md](../../AGENTS.md)，安全边界见 [SECURITY.md](../../SECURITY.md)，设计取舍见 [ADR 0006](../adr/0006-m7-attachments-and-deployment.md)。

## 1. 拓扑、端口与容器用户

```
浏览器
  │ HTTPS (443 → 容器 8443) / HTTP (80 → 容器 8080，自动跳转 HTTPS)
  ▼
Caddy（uid 10001，cap_drop ALL）
  ├── /api/*（含 /api/v1/ws WSS 升级与 /api/auth/*） → server:3001（内网）
  └── 其余路径                                        → web:3000（内网）

  storage 子域名 HTTPS（S3_PUBLIC_ENDPOINT）           → rustfs:9000（内网，保留原始 Host 以匹配预签名）
```

- **宿主机只开放 Caddy 的 80/443**（或自定义 `HTTP_PORT`/`HTTPS_PORT` 外部映射）。PostgreSQL、Redis、RustFS 的 9000/5432/6379 和 Server 的 3001 **都不映射宿主机端口**，只在 Compose 内部网络互通。
- 非 root 运行：Server、Worker、Web 以 `oven/bun:1.4.5` 内置 `bun`（uid 1000）运行；Caddy 自定义镜像以 `caddy`（uid 10001）运行且丢弃全部 Linux capabilities（监听容器内非特权端口 8080/8443）；RustFS 镜像自带 `rustfs`（uid 10001）；官方 Postgres 入口初始化后降权到 `postgres` 用户。
- `server` 在 v0.4.0 **必须保持 1 个副本**：IM outbox 在线推送面向单 Hono 进程设计。`worker` 如需扩容，请同步评估模型并发配额与每日 token 预算。

## 2. 准备环境与密钥

要求：安装 Docker Engine（或 Docker Desktop / OrbStack）与 Docker Compose v2，准备一个指向服务器公网 IP 的域名（主站如 `chat.example.com`、对象存储如 `storage.example.com`），开放防火墙入方向 TCP 80 和 443（Caddy 用于 ACME HTTP-01 证书签发与 HTTPS 服务）。

在部署目录创建 `.env.prod`（`.gitignore` 已忽略 `.env.*`，**切勿提交**）：

```bash
cat > .env.prod <<EOF
POSTGRES_PASSWORD=$(openssl rand -hex 24)
REDIS_PASSWORD=$(openssl rand -hex 24)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
S3_ACCESS_KEY_ID=flockai-$(openssl rand -hex 8)
S3_SECRET_ACCESS_KEY=$(openssl rand -hex 32)
S3_BUCKET=flockai-uploads

APP_ORIGIN=https://chat.example.com
S3_PUBLIC_ENDPOINT=https://storage.example.com

# 可选：平台默认模型清单与供应商密钥（平台密钥仅进入 worker 容器）
AGENT_MODELS=[]
# AGENT_MODELS='[{"provider":"openai","model":"gpt-4.1-mini","apiProtocol":"openai-responses"}]'
# OPENAI_API_KEY=
# ANTHROPIC_API_KEY=
# 可选：用户自助 BYOK「模型与密钥」加密主密钥（用 openssl rand -hex 32 生成，server 与 worker 必须一致）
MODEL_CREDENTIALS_SECRET=
MODEL_ALLOW_PRIVATE_BASE_URL=false
EOF
chmod 600 .env.prod
```

注意：

- `POSTGRES_PASSWORD` 和 `REDIS_PASSWORD` 会同时用于服务自身配置和 `DATABASE_URL` / `REDIS_URL` 拼接，因此**请用上面的十六进制生成命令**（避免 `@`、`:`、`/`、`%` 等需要 URL 编码的字符导致连接串与密码不一致）。已有数据卷的 Postgres 沿用首次初始化密码，修改 `POSTGRES_PASSWORD` 不会改库内密码。
- `APP_ORIGIN` 与 `BETTER_AUTH_URL` 必须完全一致且为 HTTPS；生产模式下服务端启动强制检查 HTTPS，否则拒绝启动。
- `S3_PUBLIC_ENDPOINT` 必须与 `APP_ORIGIN` 不同站点键（Caddyfile 为两个独立虚拟主机），例如 `storage.example.com`；不要让浏览器去访问容器内部域名 `rustfs`。服务端 `S3_ENDPOINT` 在 Compose 内固定为 `http://rustfs:9000`。
- 平台默认模型的 API 密钥（`OPENAI_API_KEY`/`ANTHROPIC_API_KEY`）只配置给 `worker` 服务，不会传给 `server` 或 `web`。启用用户在「设置 → 模型与密钥」自助添加模型连接（BYOK）时，必须给 `server` 与 `worker` 配置**相同**的 `MODEL_CREDENTIALS_SECRET`（`openssl rand -hex 32` 生成，支持 AES-256-GCM 加密落库、server 写入与测试解密、worker 执行解密）；未设置时用户保存连接会收到明确中文错误码，不影响平台默认模型与真人聊天。BYOK 密钥任何接口都只返回后四位掩码，run 快照不含明文。`MODEL_ALLOW_PRIVATE_BASE_URL` 默认 `false`（拒绝私网/本机 HTTP 接口与云元数据地址），只有自托管本机 Ollama 等本地模型端点时才显式改为 `true`。`AGENT_MODELS` 与本人模型连接均为空时不能新建智能体并会引导去模型设置。`provider: "mock"` 只在 `NODE_ENV=test` 允许。主密钥轮换需重新录入或迁移密文。
- `AGENT_LIMITS` 可选 JSON 覆盖默认执行预算（步数、token、时长、工具次数、日预算与并发）。

## 3. 冷启动、迁移与存储初始化

Compose 中的 `init` 一次性容器在 PostgreSQL 和 RustFS 健康检查通过后执行 `bun dist/migrate.js`（应用 `packages/database/drizzle` 全部 SQL 迁移，写入 `drizzle.__drizzle_migrations` 记录）和 `bun dist/init-storage.js`（幂等建桶 + 写入 `AllowedOrigin=APP_ORIGIN` 的桶 CORS）。只有 `init` 以退出码 0 结束后，`server` 和 `worker` 才会启动；随后 `web` 等待 `server` 就绪，`caddy` 等待 `server` 与 `web` 就绪。

```bash
docker compose --env-file .env.prod -f compose.prod.yaml config --quiet
docker compose --env-file .env.prod -f compose.prod.yaml up -d --build
docker compose --env-file .env.prod -f compose.prod.yaml ps -a
```

验证服务状态：

```bash
# 所有长驻服务应为 healthy，init 应为 Exited (0)
docker compose --env-file .env.prod -f compose.prod.yaml ps -a

# 存活（进程可响应）与就绪（数据库迁移表齐全且 S3 桶可达）
curl -fsS https://chat.example.com/api/v1/healthz
curl -fsS https://chat.example.com/api/v1/readyz

# 验证非 root 用户
for svc in server worker web caddy; do
  echo -n "$svc: "
  docker compose --env-file .env.prod -f compose.prod.yaml exec -T "$svc" id
done

# 重复执行迁移幂等（业务运行中也可重跑 init，不会重复建表）
docker compose --env-file .env.prod -f compose.prod.yaml run --rm init
```

`readyz` 在 PostgreSQL 断开或缺失已要求的数据表（含 M7 `flockai.attachments`）、或配置的 RustFS 桶不可访问时返回 HTTP 503 和稳定错误码 `DEPENDENCY_UNAVAILABLE`，不会泄露连接串或 SQL。

## 4. 本地 HTTPS 演练（无公网域名）

仓库附带了 `docker/compose.local.yaml`：使用 Compose `!override` 把 Caddy 宿主机端口限定为回环 `127.0.0.1:8443`（应用）与 `127.0.0.1:8444`（对象存储），不占用宿主机的 80/443。当 `APP_ORIGIN=https://localhost:8443`、`S3_PUBLIC_ENDPOINT=https://localhost:8444` 时，Caddy 自动使用内置本地 CA 为 `localhost` 签发证书（`skip_install_trust` 已配置，容器无需写系统信任库）。

> 请用 `localhost` 而不是 `127.0.0.1` 访问：浏览器与 curl 对 IP 字面量默认不发送 TLS SNI，而 `localhost` 会发送 SNI，Caddy 才能匹配证书与站点虚拟主机。

`.env`（例如放到 `/tmp/flockai-local.env`）示例：

```bash
POSTGRES_PASSWORD=$(openssl rand -hex 24)
REDIS_PASSWORD=$(openssl rand -hex 24)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
S3_ACCESS_KEY_ID=flockai-$(openssl rand -hex 8)
S3_SECRET_ACCESS_KEY=$(openssl rand -hex 32)
APP_ORIGIN=https://localhost:8443
S3_PUBLIC_ENDPOINT=https://localhost:8444
S3_BUCKET=flockai-uploads
AGENT_MODELS=[]
```

将上述内容按实际随机值生成写入 `/tmp/flockai-local.env`（`.env.prod` 格式），执行：

```bash
docker compose -p flockai-local --env-file /tmp/flockai-local.env   -f compose.prod.yaml -f docker/compose.local.yaml up -d --build
```

本地访问时需要信任 Caddy 本地 CA 根证书（仅测试环境使用，不要装入生产机器信任库）：

```bash
docker cp flockai-local-caddy-1:/data/caddy/pki/authorities/local/root.crt /tmp/flockai-local-root.crt
curl --cacert /tmp/flockai-local-root.crt -fsS https://localhost:8443/api/v1/readyz

# 对整套部署做冒烟验收（注册、私聊 WSS、群聊图片上传、授权下载与非成员 404）：
BASE_URL="https://localhost:8443" SELF_SIGNED_TLS=1 bun run smoke:deployment
```

脚本冒烟会注册随机测试账号与消息，因此请在隔离/测试实例上运行，不要在正式生产实例上运行。

## 5. 配置与限额速查

| 变量                                        | 默认值 / 要求                                     | 作用                                                                            |
| ------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`                         | 必填（十六进制推荐）                              | PostgreSQL 与内部 `DATABASE_URL`                                                |
| `REDIS_PASSWORD`                            | 必填（十六进制推荐）                              | Redis `--requirepass` 与 Worker `REDIS_URL`（含认证）                           |
| `BETTER_AUTH_SECRET`                        | 必填，至少 32 字符随机值                          | Better Auth 会话签名密钥                                                        |
| `APP_ORIGIN`                                | 必填 HTTPS 来源                                   | Web 公开来源、CORS/Origin 白名单、Auth baseURL、桶 CORS                         |
| `S3_PUBLIC_ENDPOINT`                        | 必填浏览器可达 HTTPS 来源                         | 预签名 PUT/GET URL 的签名 Host 与 Caddy 存储站点地址                            |
| `S3_BUCKET`                                 | `flockai-uploads`                                 | 私有对象桶名                                                                    |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | 必填非默认密钥                                    | RustFS 服务端凭据与预签名密钥（只进入 Server/init 与 RustFS）                   |
| `S3_ENDPOINT`（容器内固定）                 | `http://rustfs:9000`                              | Server 内网访问 RustFS 的地址（本地 `.env` 中它与 `S3_PUBLIC_ENDPOINT` 可相同） |
| `ATTACHMENT_MAX_BYTES`                      | `10485760`（10 MiB；范围 1 KiB–50 MiB）           | 单文件大小上限（申请与完成阶段双重校验）                                        |
| `ATTACHMENT_MAX_PER_MESSAGE`                | `4`（1–10，且协议 schema 上限为 10）              | 每条消息附件数上限；Web 界面与路由默认一致上限 4                                |
| `S3_UPLOAD_URL_TTL_SECONDS`                 | `300`（60–900）                                   | 预签名上传 URL 有效期                                                           |
| `S3_DOWNLOAD_URL_TTL_SECONDS`               | `60`（15–600）                                    | 预签名下载 URL 有效期                                                           |
| `ATTACHMENT_DOWNLOADS_PER_MINUTE`           | `600`（10–100000）                                | 单 Actor 每分钟下载授权请求上限                                                 |
| `IM_MESSAGE_LENGTH`                         | `4000`                                            | 单条消息正文最大字符数（纯附件消息正文可为空）                                  |
| `IM_WRITES_PER_MINUTE`                      | `120`                                             | 单 Actor 会话/消息写请求频率上限                                                |
| `AUTH_SIGN_UP_LIMIT` / `AUTH_SIGN_IN_LIMIT` | `10` / `20`（窗口 `AUTH_RATE_WINDOW_SECONDS=60`） | 单 API 进程内注册/登录限流，客户端 IP 头不参与限流（防伪造）                    |

Web 输入框侧附件数量上限与默认 10 MiB 大小提示写死为协议默认值；如果调低服务端 `ATTACHMENT_MAX_BYTES` 或 `ATTACHMENT_MAX_PER_MESSAGE`，服务端仍会严格执行更低上限并返回清晰错误码（UI 显示对应失败提示），但界面按钮提示文案仍以默认值显示。

## 6. 备份、恢复与数据留存

### 6.1 备份

使用 `scripts/backup.sh`（需要宿主机有 `bash` 和 `shasum` 或 `sha256sum`；tar 与 pg 工具都通过容器执行，宿主机无需装 Postgres 客户端）：

```bash
PROJECT_NAME=flockai-prod \
COMPOSE_FILES="compose.prod.yaml" \
ENV_FILE="$PWD/.env.prod" \
BACKUP_DIR="$PWD/backups/manual-01" \
bash scripts/backup.sh
```

参数：`PROJECT_NAME` 必须与部署时 `-p` 或 Compose 默认项目名一致（`compose.prod.yaml` 默认使用项目目录名，显式传 `-p` 更可控；部署时也建议固定 `-p flockai-prod` 并让脚本用同名 `PROJECT_NAME`）。若部署时用了自定义 `COMPOSE_PROJECT_NAME`，同时传给脚本。

备份流程保证一致性：

1. 暂停 `server` 与 `worker`（脚本 `trap` 保证无论成功失败都会恢复这两个服务；停止期间 Web 仍在线但发送和 Agent 执行会暂停）。
2. **先把整个 RustFS 数据卷打包为 `rustfs-data.tar`**。
3. **再执行 `pg_dump -U flockai -d flockai -Fc` 输出 `postgres.dump`**。

先存对象再存数据库顺序不变量：数据库里任何已提交的附件行所引用的对象，在 `pg_dump` 之前一定已写入 RustFS 且已被打包。极端情况下对象归档里多出几个刚上传但还没发消息的对象，只是无害孤儿，而不会出现“数据库引用不存在的对象”。

产出目录包含 `postgres.dump`、`rustfs-data.tar`、两者的 `.sha256` 和 `manifest.json`。注意：本地 `backups/` 只是同盘副本，**生产必须把备份目录加密后复制到异机/异地存储**并设置访问权限 `chmod -R go-rwx`。备份文件包含全部聊天与文件明文，保密级别等同于数据库。建议 RPO 按每日一次全量备份起步，RTO 在演练中实测记录。

### 6.2 恢复（默认零破坏演练）

`scripts/restore.sh` 默认**不覆盖原库或原卷**，而是恢复到指定的新数据库名（默认 `flockai_restore`）和新的 RustFS 卷名：

```bash
PROJECT_NAME=flockai-prod \
COMPOSE_FILES="compose.prod.yaml" \
ENV_FILE="$PWD/.env.prod" \
BACKUP_DIR="$PWD/backups/manual-01" \
TARGET_DB_NAME=flockai_restore \
TARGET_RUSTFS_VOLUME=flockai-restore-rustfs \
bash scripts/restore.sh --yes
```

脚本先验证 SHA-256，然后创建全新数据库执行 `pg_restore --no-owner`、创建全新卷解压对象归档，并打印 `users=`、`messages=`、`attachments=` 行数。如果目标数据库已有 `flockai` schema 表、或目标卷非空，脚本拒绝继续，除非显式加 `--force-target`（仅在确认要重建演练环境时使用）。脚本强制要求 `--yes`，缺少时退出码 2 打印用法。

验证恢复数据可用（不影响线上原库）：

1. 使用恢复后的库名与卷启动一套隔离的验证项目（或临时给一套测试 `server` 指定 `DATABASE_URL` 指向 `flockai_restore`，并将 RustFS 指向挂载恢复卷的实例或对象拷贝），执行迁移检查与 `readyz`。
2. 用备份前后的测试用户登录，核对消息历史、`seq` 顺序、未读计数和下载一个已发送的图片/文件附件（大小与哈希一致）。
3. 演练结束后清理演练副本：`docker compose ... exec -T postgres dropdb -U flockai flockai_restore` 并 `docker volume rm flockai-restore-rustfs`（仅在确认无需保留该演练副本时执行）。

若要正式把生产切到恢复副本（灾难恢复场景）：先在维护窗口停止原项目 `server`/`worker`/`web`，将恢复库与恢复卷提升为新部署的数据源（或在新 Compose 项目验证通过后将域名 DNS/入口切到新项目），再开放写入。绝不在未备份原数据的情况下强行对运行中的生产库 `--force-target` 覆盖。

### 6.3 数据留存与删除策略（v0.4.0 现状）

- **已发送消息与已绑定附件**：持久保存在 PostgreSQL 与 RustFS；v0.4.0 尚未提供用户侧删除消息/解散清空历史的 API，管理员删除账号的数据清理流程需通过 SQL/对象存储管理工具人工按外键关系处理并验证。这是 MVP 已知限制，不在文档中夸大“自动合规删除”能力。
- **被拒绝（MIME/大小不符）的上传**：在 `complete` 校验失败时立即从 RustFS 删除对象，数据库只保留无正文的 `rejected` 状态审计行。
- **未绑定到消息的暂存上传（`pending` 或 `ready` 但从未发送）**：默认超过 24 小时（`ATTACHMENT_ORPHAN_TTL_HOURS` 可配 1–720 小时）可由运维者清理：

  ```bash
  # 本地开发（.env 配置了 S3_*）
  bun run attachments:cleanup

  # Compose 生产（在已具备 S3_* 与 DATABASE_URL 的 server 容器内执行）
  docker compose --env-file .env.prod -f compose.prod.yaml exec -T server bun dist/cleanup-attachments.js
  ```

  清理先删除 S3 对象成功后再删数据库记录，单次最多分批清理 10×200 个对象，可放入宿主机 cron / systemd timer 每小时执行。
- 日志只输出请求/运行标识、固定错误码和状态码（Server 异常日志含 `requestId` 和 `INTERNAL_ERROR`），不打印消息正文、附件内容、工具参数原文或密钥；Docker `json-file` 日志已配置 `max-size: 10m, max-file: 3` 防磁盘撑爆。备份副本的保留周期（建议如保留最近 7 个日备 + 4 个周备，加密异地存放）由部署方在 cron 脚本中约定。

## 7. 升级与回滚

升级步骤：

1. 先在测试环境跑通 `bun run typecheck && bun run lint && bun run test`、集成与 E2E 测试。
2. 生产升级前执行一次 `scripts/backup.sh`。
3. 拉取已审查的提交后执行：

   ```bash
   docker compose --env-file .env.prod -f compose.prod.yaml up -d --build
   docker compose --env-file .env.prod -f compose.prod.yaml run --rm init
   ```

   `up -d --build` 本身也会先跑新的 `init`（因为 server/worker 依赖 `init` 成功完成），显式再跑一次 `init` 只是为了确认迁移记录幂等。

回滚步骤（应用层回滚）：

- M0–M7 的数据库迁移均为向前增量（新增表或新增带默认/可空列），回滚应用前**先暂停 worker**，再把 `server`、`web`、`worker`、`init` 切回上一版本镜像重新部署（本地构建场景：`git checkout <上一版本commit>` 后重新 `up -d --build server web worker`）。
- 新增表/列保留在数据库中不会破坏旧版代码；M7 写入的附件在回滚到 M6 Web 时不会显示为文件卡片（`parts` 中原有文本部分仍可见）。若故障涉及 M7 附件或群协作本身，优先前向修复而不是回滚数据库。
- 不做 `git reset --hard`、不删除 Docker 卷或执行 `docker compose down -v`（`-v` 会清空数据库和对象存储数据！）。

## 8. 故障恢复演练建议

本仓库在 M7 验收中实测了以下场景：

- 停止/暂停 Redis 后恢复，Worker 与队列恢复消费、Agent 状态不锁死（见 M4 集成测试）；Worker 进程 SIGTERM 优雅退出。
- 暂停 PostgreSQL 后 `readyz` 返回 503、`healthz` 仍返回 200；恢复数据库后 `readyz` 回到 200（见 M0/M1 验证记录与 M7 容器演练）。
- 断网 WebSocket 客户端自动指数退避重连、按 `seq` 补拉遗漏消息；流式增量出现缺口时通过 HTTP run 快照恢复。
- 全栈备份 → 恢复到独立新库和新卷 → 数据行数与附件对象校验一致（演练命令见 6.1/6.2）。

## 9. 明确限制（不要误解为已支持）

- **单进程实时投递**：`server` 只能跑 1 个副本；多副本 WS 投递尚未接入 Redis pub/sub 跨进程扇出（后续 ADR 再设计）。
- **生产环境变量 `AGENT_MODELS`、BYOK 与密钥**：模型调用按用户配置产生供应商费用，平台默认 `AGENT_MODELS=[]` 关闭；若开放用户自助模型连接，需配置非默认强随机 `MODEL_CREDENTIALS_SECRET` 并保持 `MODEL_ALLOW_PRIVATE_BASE_URL=false`。`mock` 模型在生产禁用。
- **外部 MCP 传输**：策略层与双层 allowlist 已实现并默认全拒，但外部第三方 MCP server 的 stdio/HTTP 连接未开放（需维护者另行批准依赖与网络范围）。
- **任意 URL 抓取工具**：不向模型开放；SSRF 地址守卫存在 Bun `fetch` DNS 校验与建连之间的理论 TOCTOU 窗口（见 ADR 0005）。
- **邮件验证与找回密码**：尚未接入邮件服务；请妥善保管密码。
- **邮件/客户端推送通知、音视频、E2EE、移动端原生 App**：不在 v0.4.0 范围内。
