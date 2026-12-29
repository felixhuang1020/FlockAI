# 安全政策（SECURITY）

## 支持范围

FlockAI 目前处于开源 MVP 阶段（目标版本 v0.4.0）。安全修复仅针对仓库默认分支 `main` 和正式发布的最新版本；历史里程碑快照（M0–M6）不再单独提供安全补丁。

## 报告漏洞

请不要在公开 Issue、Pull Request 或讨论区披露可被利用的漏洞细节、复现载荷、密钥或真实用户数据。

- 首选渠道：通过 GitHub 的私密安全报告入口提交漏洞报告（需仓库维护者启用 Private Vulnerability Reporting）：
  <https://github.com/felixhuang1020/FlockAI/security/advisories/new>
- 如果上述入口不可用，请先开一个不包含任何漏洞细节的公开 Issue，标题仅写“请求安全报告私密联系方式”，维护者会回复可用的私密渠道。

报告时建议包含：

1. 受影响的组件、版本或提交哈希以及部署方式（本地开发或 Compose 自托管）。
2. 漏洞类型（例如越权读取会话或附件、身份伪造、XSS、CSRF、SSRF、密钥泄露）。
3. 最小可复现步骤、必要的测试账户/角色条件与预期/实际行为。
4. 影响范围评估和你已验证过的规避措施（如有）。

维护者目标响应时间（非合同承诺）：

- 收到报告后 72 小时内确认收到并安排初步评估。
- 严重（Critical/High，例如跨会话数据泄露、认证绕过、RCE）问题优先处理并尽快给出修复与升级指引。
- 修复发布前，请给维护者合理的协调披露时间，避免公开 PoC 或真实用户数据。

## 部署者的安全基线

- 生产必须使用 HTTPS/WSS；`APP_ORIGIN` 与 `BETTER_AUTH_URL` 必须一致且为单一 HTTPS 来源（服务端启动时强制校验）。
- `BETTER_AUTH_SECRET`、PostgreSQL/Redis 密码和 RustFS/S3 密钥必须由部署环境注入的高强度随机值，禁止使用示例默认值。不要把服务端密钥放入 `NEXT_PUBLIC_*` 变量或下发给浏览器、模型提示。
- PostgreSQL、Redis 和 RustFS 管理端口不要直接暴露到公网；`compose.prod.yaml` 默认只通过内部 Docker 网络互通，外部流量只经由 Caddy 的 HTTP(S) 入口。
- `server` 在 v0.4.0 保持 **1 个副本**：IM outbox 实时分发按单 Hono 进程设计（见 `docs/adr/0001-m2-message-delivery.md`）。`worker` 扩容前须确认模型与日预算配额。
- 没有端到端加密（E2EE）：服务器和部署管理员能够读取数据库消息明文，模型供应商会收到必要的授权文本上下文。请勿向平台发送你不愿让部署者或模型供应商看到的机密。

## 安全边界与已知限制

- 权限由服务端校验：Better Auth Cookie 会话 + 每个 HTTP/WS/任务/下载请求的资源级授权、Origin 校验与按 Actor/来源限流。模型提示不能授予权限。
- 附件私有存储于 RustFS：只接受图片（PNG/JPEG/WebP/GIF）、PDF 与纯文本（UTF-8），按魔数与编码校验内容、核对实际对象大小；下载按消息可见性与当前成员身份签发短期预签名 URL。非图片一律以 `application/octet-stream` 下载以降低内嵌内容执行风险。
- 附件上传 **未集成第三方杀毒/沙箱扫描**；如果用于高对抗公网环境，建议在对象存储侧增加额外扫描与隔离策略后再开放更大文件类型。
- 模型默认工具注册表只含只读文本统计工具；MCP 工具默认全拒白名单；外部第三方 MCP server 传输连接未启用；模型不暴露任意 URL 抓取工具（SSRF DNS rebinding TOCTOU 残余风险见 ADR 0005）。
- 附件文件字节本身不会发送给 LLM（v0.4.0 模型只读取授权文本上下文）。
