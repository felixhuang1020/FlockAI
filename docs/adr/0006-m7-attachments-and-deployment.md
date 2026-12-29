# M7 私有附件与自托管部署设计

M7 需要让图片和文件进入统一的 IM 消息时间轴，并提供可独立部署、权限与密钥边界清晰的开源 MVP。约束以 AGENTS.md 为准：附件必须存放在私有对象存储、不能信任客户端声明的 MIME、按会话成员与可见边界授权下载；对象存储选型由维护者指定为开源的 RustFS（S3 兼容），全项目不再使用 MinIO（MinIO 社区版已转为闭源分发）。

## 对象存储与 Bun 运行时适配

- 使用 Bun 内置的 `Bun.S3Client` 完成预签名 PUT/GET、`stat`（HEAD 获取真实大小）、`slice(0, 1024).bytes()` Range 读取和对象删除，**不引入额外 S3 SDK 依赖**。Bun 1.4.5 的 `S3Client` 支持 `presign({ method, expiresIn, type })`，其中 GET 的 `type` 会写入已签名的 `response-content-type` 查询参数，实测在 `rustfs/rustfs:1.1.0` 上生效。
- 预签名与内网访问分离：服务端内网读写使用 `S3_ENDPOINT`（Compose 中为 `http://rustfs:9000`），生成给浏览器的预签名 URL 使用 `S3_PUBLIC_ENDPOINT`（浏览器可达且经 Caddy 反代到 `rustfs:9000` 的地址）。因为 SigV4 签名覆盖 `host` 头，Caddy `reverse_proxy` 默认保留原始 Host，浏览器请求的 Host 与预签名 Host 一致，签名保持有效。
- 建桶与桶级 CORS 不属于 `Bun.S3Client` 方法，使用约 60 行的 AWS SigV4 REST 签名请求完成幂等 `PUT /<bucket>` 与 `PUT /<bucket>?cors`。CORS `AllowedOrigin` 精确设为 `APP_ORIGIN`（单个来源），`AllowedMethod` 限定 `PUT, GET, HEAD`，`AllowedHeader: *`，不使用通配来源。`storage:init` 与 Compose `init` 一次性任务负责显式幂等建桶与写入 CORS；API 启动时先 HEAD 桶检查，仅在桶不存在时才调用 `ensureBucket()`，避免日常重启重写 CORS 元数据或覆盖运维手动调整的配置。

## 上传、内容校验与消息绑定

流程：

1. `POST /api/v1/attachments/upload`：登录 + `Origin` CSRF 校验 + 上传限流（默认 60 次/分钟）。入参 `{ fileName, contentType, sizeBytes }` 经 Zod 严格校验；文件名剥离路径分隔（含 Windows 反斜杠）、控制字符与首尾点号并截断到 200 码点。大小超过 `ATTACHMENT_MAX_BYTES`（默认 10 MiB，允许 1 KiB–50 MiB）直接 413。写入 `attachments` 表 `pending` 行与随机对象键 `attachments/<uploaderActorId>/<uuid>`，返回 300 秒有效期的预签名 PUT URL（只签名 `host` 头）。
2. 浏览器携带 `Content-Type` 直接 PUT 文件字节到 RustFS（不经 Next/Hono 代理，避免大文件占用 API 内存与 Next 代理体限制）。
3. `POST /api/v1/attachments/:id/complete`：仅上传者本人可操作（他人 404 防探测）。服务端从 S3 读取 `stat.size` 核对实际大小与 `declaredSize` 一致且未超限；**客户端伪造小 declaredSize 但实际 PUT 更大对象会在这一步被 413 拒绝并删除对象**。
   - 二进制类型读取前 1024 字节做魔数校验：PNG 8 字节签名、JPEG `FF D8 FF`、GIF `GIF87a/GIF89a`、WebP `RIFF....WEBP`、PDF 前 1024 字节内 `%PDF-`。
   - `text/plain` 读取完整对象按严格 UTF-8 解码（避免多字节字符跨块误判），拒绝 NUL、BOM 之外的非法序列与除 `\t\n\r` 外的 C0 控制字符和 DEL。
   - 校验失败：先删除 S3 对象，再把数据库行置为 `rejected`；后续 complete 或发消息绑定均拒绝。校验通过：`completeAttachmentRecord` 原子把 `pending → ready` 写入服务端确认的 `mimeType` 与 `sizeBytes`。重复 complete 幂等返回同一 AttachmentInfo。
4. `POST /conversations/:id/messages` 增加可选 `attachmentIds`（去重检查、每条消息上限 `ATTACHMENT_MAX_PER_MESSAGE` 默认 4）。`text` 允许为空串但消息必须有非空文本或至少一个附件。`insertMessage` 在持有会话行锁的同一事务里对附件行加 `FOR UPDATE` 锁，校验：属于当前发送者、`state='ready'`、且未绑定到其他消息；随后分配 `seq` 写 `messages`、按 `position` 绑定附件并写 IM outbox（AI 触发判断逻辑沿用 M5/M6，不依赖消息 text 非空）。相同 `clientMessageId` 重试必须文本、格式、引用、提及和附件列表完全一致，否则 409 冲突；已绑定到该消息的附件在幂等重试时合法。附件 ID 绑定到 A 消息后不能再用于 B 消息。
5. 协议 `message.parts` 改为固定首元素 `{ type: "text", text }`（纯附件消息为 `""`），后续追加 `{ type: "image" | "file", attachmentId }`，并新增可选 `attachments` 元数据数组（`id, fileName, mimeType, sizeBytes, kind`）。旧的纯文本消费方（`parts[0].text`）继续可用；历史、HTTP 发送响应、outbox 和实时 `message.created` 均附带同样的附件数据。引用纯附件消息时预览摘要回退为 `[附件消息]`；Agent 上下文加载时把空 `messages.text` 映射为占位文本 `[附件消息]`，**模型不会收到图片或文件字节**（v0.4.0 仅文本上下文进模型）。

## 私有下载授权与展示安全

`GET /api/v1/attachments/:id/download` 要求登录并受独立下载限流（默认 600 次/分钟，可配置）。授权条件满足其一才允许：

- 当前用户就是上传者本人且附件 `state='ready'`（便于发送前预览）；或
- 附件已绑定到某会话消息，且当前请求者是该会话有效成员，并在事务内 `lockConversation` 共享锁下复核绑定消息 `seq > viewer.visibleAfterSeq`。

否则统一返回 404（不区分“不存在”与“无权限”），非成员、晚入群越界成员与被移除成员均不可下载。授权通过后返回 302 重定向到有效期默认 60 秒（可配置 15–600 秒）的预签名 GET URL，并设置 `Cache-Control: private, no-store` 和 `Referrer-Policy: no-referrer`。重定向的 S3 URL 带签名 `response-content-type`：图片（非 `?download=1` 强制下载时）固定为服务端验证过的安全图片 MIME；其他所有类型（PDF、文本及强制下载的图片）一律返回 `application/octet-stream`，强制浏览器下载而非内联执行，避免上传伪造 HTML/SVG 或含 JavaScript PDF 导致同源/存储域脚本执行。API 全局响应补充 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy` 安全头，Web `next.config.ts` 同步设置安全响应头并关闭 `X-Powered-By`。

数据模型 `0008_m7_attachments.sql` 只新增 `attachments` 表与索引/检查约束（含 `(messageId, position)` 条件唯一索引、`state` 约束、绑定一致性约束、`(conversationId, messageId) → messages(conversationId, id)` 复合外键），不改写既有消息数据。`readyz` 迁移探针同步要求 `flockai.attachments` 存在，且配置了 S3 时 `readyz` 同时探测 S3 桶 HEAD 可达。

## 孤儿附件留存与清理

- 已绑定到消息的附件随消息保留（MVP 没有用户侧消息删除功能，因此不提供删除已发送附件的 API）。
- 未绑定的 `pending` / `ready` 附件属于未完成发送的暂存对象。提供 `bun run attachments:cleanup`（容器内 `docker compose exec server bun dist/cleanup-attachments.js`）清理超过 `ATTACHMENT_ORPHAN_TTL_HOURS`（默认 24 小时，范围 1–720）且 `message_id IS NULL` 的对象：**先从 S3 删除对象成功后再删数据库行**，S3 删除失败的行保留键记录以便下次重试，不制造无索引孤儿对象。建议由运维者在宿主机 cron / systemd timer 定时执行（脚本本身不内建后台守护循环）。
- 校验失败被 `rejected` 的对象在拒绝时即已从 S3 删除，数据库保留无正文的审计行（无对象内容）。

## 全栈 Compose 与非 root 部署

- `compose.prod.yaml` 包含 `postgres`、`redis`、`rustfs`、`init`（一次性迁移 + 建桶/CORS）、`server`、`worker`、`web` 与 `caddy`。内部数据与计算服务**均不映射宿主机端口**，只有 Caddy 暴露 HTTP(S) 端口。`init` 以 `service_completed_successfully` 作为 server/worker 启动前置条件，保证迁移先于业务进程。
- 镜像基于本地已验证的 `oven/bun:1.4.5`、`caddy:2.10.2-alpine` 及官方 `postgres:18.7`、`redis:7.4.9-alpine`、`rustfs/rustfs:1.1.0`：
  - Server 与 Worker 用 Bun bundler 打成自包含单文件（Worker 原本 `--packages=external`，M7 改为完整打包并实测启动输出 `AGENT_WORKER_READY`、SIGTERM 退出码 0），运行阶段只含产物和 Bun 运行时，以镜像自带非 root `bun`（uid 1000）用户运行。
  - Web 使用 Next `output: "standalone"`（含 `outputFileTracingRoot` 指向 monorepo 根），构建阶段清理未使用的 `sharp`/`@img` 目录与符号链接（项目不使用 `next/image` 且已配置 `images.unoptimized: true`，因此无需分发 LGPL `libvips` 原生二进制），运行阶段用 `bun apps/web/server.js` 启动，实测在 Bun 下正常服务且带安全头。`INTERNAL_API_ORIGIN=http://server:3001` 在构建和运行时一致注入；HTTPS 页面未显式配置 `NEXT_PUBLIC_WS_ORIGIN` 时 SDK 默认同源 `wss://<host>/api/v1/ws`，由 Caddy 反代到 `server:3001`（Caddy `reverse_proxy` 原生支持 WebSocket upgrade，`flush_interval -1` 即时推送流式分块）。
  - Caddy 通过自建 `docker/Dockerfile.caddy` 添加 uid/gid 10001 用户并移交 `/data`、`/config` 所有权；Caddy 配置全局 `http_port 8080` / `https_port 8443`（非特权端口，配合宿主机端口映射 `80→8080`、`443→8443`），容器 `cap_drop: [ALL]`、`USER 10001:10001`。
- `docker/Caddyfile` 两个虚拟主机：应用域名 `APP_ORIGIN`（`/api/*` 反代到 `server:3001` 包含 WebSocket，其余反代到 `web:3000`）和存储域名 `S3_PUBLIC_ENDPOINT`（反代到 `rustfs:9000`）。生产域名自动使用 Let's Encrypt ACME 证书；本地演练使用 `https://127.0.0.1:8443` 与 `https://127.0.0.1:8444` IP 地址时，Caddy 自动使用内置本地 CA 签发证书。`docker/compose.local.yaml` 仅覆盖 Caddy 端口映射用于本地 8443/8444 演练。
- `server` 强制 **1 副本**（IM outbox 本地推送按单 Hono 进程设计，见 ADR 0001）。所有长驻服务设置 `restart: unless-stopped`、优雅停止 `stop_grace_period`、CPU/内存上限、JSON 文件日志轮转（10 MiB × 3）与容器级健康检查。

## 备份、恢复与回滚

- `scripts/backup.sh` 短暂停止 `server`/`worker` 写流量（`trap` 确保退出时恢复启动），**先归档 RustFS 卷再执行 `pg_dump -Fc`**：这样数据库转储里引用的所有已提交对象都早于或包含在对象归档中（极端情况下归档里多出刚上传未发消息的对象只是无害孤儿，不会出现数据库指向不存在对象）。同时生成 SHA-256 校验和与 `manifest.json`；宿主机 `backups/` 已加入 `.gitignore`。
- `scripts/restore.sh` 强制要求 `--yes` 参数；默认恢复到全新的数据库名（`flockai_restore`）和全新的 RustFS 卷名，目标非空时拒绝覆盖，除非显式加 `--force-target`。数据库转储带校验和检查并执行 `pg_restore`；对象归档解压进新卷。
- 回滚应用：先停 `worker` 与新流量写入，恢复上一版本镜像，数据库迁移 M0–M7 均为增量（新增表/可空列），旧代码忽略新增表/列。回滚前若已写入含附件的消息，旧版客户端只忽略 `attachments` 元数据而保留文本部分；如需完整恢复附件功能，前向修复优先于数据库回滚。
