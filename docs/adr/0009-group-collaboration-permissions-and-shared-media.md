# ADR 0009：群头像与群权限策略、共享媒体面板及零抓取链接卡片（MS6-05）

- 状态：已采纳（2026-12-29）
- 关联：ROADMAP MS6-05、ADR 0003（群可见性与 `visibleAfterSeq`）、ADR 0006（私有附件与 `purpose` 校验）

## 1. 背景

M7.5 已提供 2×2 成员首字拼图群头像、群名称/公告编辑（仅群主/管理员）和 72 小时撤回、全文搜索等基本功。M7.6 的 MS6-05 需要补齐：

1. 自定义群头像上传、在会话列表/聊天头部/详情面板统一展示，并支持恢复默认拼图。
2. 群详情右侧改为「成员 / 媒体与文件 / 设置」三个真实标签，其中「媒体与文件」按图片/文件/链接分页展示，且严格受当前成员可见范围约束。
3. 群权限支持「谁可邀请成员」「谁可改群资料」，仅真人群主/管理员可调，智能体角色恒为成员。
4. 链接展示卡片不得默认抓取任意外链（SSRF、内网元数据与第三方追踪风险）。

## 2. 备选方案

- **群头像存储**：A. 复用 `attachments` `purpose = "avatar"` 与 `conversations.avatar_attachment_id`；B. 在 `conversations` 存外部图片 URL。选 A——外部 URL 不可控、有追踪与裂图风险，复用 A 可直接沿用 RustFS 私有对象、魔数与尺寸校验和现有上传组件。
- **群权限模型**：A. 两个枚举策略列 `invite_policy` / `edit_info_policy`（`admins | all`，默认 `admins`）；B. 为每个成员存 JSON 权限覆盖表。选 A——当前需求只需两档群级策略，列级枚举带数据库 check 约束最简可审查，默认 `admins` 无损兼容既有群。
- **链接卡片生成**：A. 纯文本解析 URL 与域名展示，服务端**零外部请求**；B. 服务端抓取网页 `<title>`/OG 标签生成富卡片。选 A——B 需要完整的 SSRF/DNS 重绑定防护网关、出口代理、超时/大小限制与网页内容清洗，即便做防护也有内部网络探测面；MS6-05 明确不抓外链。

## 3. 决策

### 3.1 群头像与孤儿清理保护

- 新增迁移 `0013_ms6_group_collaboration.sql` 为 `conversations` 增加可空 `avatar_attachment_id`（外键 `attachments.id`）。默认 `null`，前端回退到既有 `GroupAvatar` 2×2 拼图。
- 绑定群头像复用 `PATCH /api/v1/conversations/:id` 入参 `avatarAttachmentId`（`null` 表示恢复默认拼图）。校验与 `/me/avatar` 一致：附件必须属于当前上传者本人、`state = 'ready'`、`purpose = 'avatar'` 且 MIME 为 `image/*`；不符合返回 `400 ATTACHMENT_NOT_USABLE`。
- `unboundAvatar()`（孤儿头像清理与回收共用的 SQL 谓词）新增 `conversations.avatar_attachment_id` 排除条件，保证已绑定群头像绝不会被后台孤儿清理误删；解绑后附件自然恢复为可回收孤儿。
- 群头像下载沿用 `purpose = 'avatar'` 的已登录用户可读语义（与个人头像、Bot 头像一致）；会话列表项、会话详情 `conversation` 均下发 `avatarAttachmentId`。

### 3.2 群权限策略与角色边界

- `invite_policy`（谁可邀请成员）与 `edit_info_policy`（谁可改群资料）取值 `admins`（仅群主和管理员，默认）或 `all`（所有真人成员）。
- **权限策略本身**：仅真人（`actors.type = 'human'`）且 `conversation_members.role` 为 `owner` 或 `admin` 者可修改；普通成员即使在策略为 `all` 时也不能改策略。
- **群资料修改**（`title` / `announcement` / `avatarAttachmentId`）：真人 `owner/admin` 始终可改；`edit_info_policy = 'all'` 时普通真人成员也可改。群资料每次真实变更写入 `group_notices`（`group.updated`）与 outbox `conversation.updated`，经 WS `conversation.changed` 触发所有成员列表与详情缓存失效，实时同步新头像、名称、公告和策略。
- **邀请成员**：`invite_policy = 'admins'` 时仅 `owner/admin` 可邀请真人；`invite_policy = 'all'` 时普通真人成员也可邀请**自己的已接受好友**（仍保留 `acceptedFriends` 好友校验，不能拉陌生人）。邀请/移除角色规则不变；邀请自己的智能体仍需所有者本人并勾选数据告知。
- **智能体恒为成员**：`changeGroupMember` 对非 `invite/remove` 动作遇到 Agent actor 一律返回 `forbidden`（服务端硬约束），数据库角色枚举本身不变，前端成员列表对智能体只展示「智能体」标识而不提供「设为管理员」按钮。

### 3.3 共享媒体与文件接口

- 路由：`GET /api/v1/conversations/:conversationId/shared?kind=image|file|link&limit=1..50&cursor=...`，非当前有效会话成员返回 `404 CONVERSATION_NOT_FOUND`（不泄露会话存在性）。
- 可见性过滤在 SQL 内连接完成：连接 `conversation_members` 限定 `viewerActorId` 且 `removed_at is null`，强制 `messages.seq > visible_after_seq`（后入群或重新入群成员看不到入群前消息附件/链接）、`messages.status = 'completed'`（撤回消息立即从共享面板消失）；图片/文件连接 `attachments` 要求 `state = 'ready'` 且 `attachments.messageId = messages.id`（复合外键保证同会话），图片按 `mime_type like 'image/%'`、文件按非 `image/%` 区分。
- 分页游标：
  - 图片/文件：按 `(messages.seq, attachments.id) < (:lastSeq, :lastAttachmentId)` 元组降序游标（`${seq}~${attachmentId}`）分页，同一条消息多个附件跨页也不会漏项或重复。
  - 链接：按源消息 `${seq}~${messageId}` 游标分页（默认每页最多 20 条源消息），对整批消息解析出的链接一次性完整展开，绝不把同一条消息的多条链接拆到两页造成游标漏项/重复。

### 3.4 共享链接零抓取安全模型

- 纯函数 `extractSafeLinks`（`@flockai/shared` 根入口导出，纯字符串与 WHATWG `URL` 解析，可在浏览器/测试安全复用，不含 `node:` 模块）：
  - 只匹配 `http://` 与 `https://`，协议层排除 `javascript:`、`data:`、`file:` 等危险协议。
  - 正则边界显式排除空白、引号与中日韩标点区段，避免中文聊天中「`https://a.com/x。下一句`」把句号与后接汉字吞进 URL 路径；再剥离尾部中英文标点并处理成对括号。
  - 通过 `URL.parse` 二次校验协议与 hostname，**丢弃 `username`/`password` 凭据与 `#fragment`**，规范化为 `protocol//host+pathname+query`（最长 2048 字符），单条消息内按规范化 URL 去重并最多取 5 条。
- **全程不调用 `fetch`、不做 DNS 解析、不请求目标 URL**：即便消息里写有 `http://169.254.169.254/...` 或内网地址，接口也只会返回它的文本字符串与主机名 `169.254.169.254`，没有任何出站流量，因此不存在链接预览 SSRF 面。
- UI「链接」子标签展示来源域名徽标（首字母）、URL、域名胶囊、原消息摘要（160 字内）与发送者/时间，并常驻中文说明「仅展示消息中写明的网址与域名，不会自动访问外部网页」。用户点击后由浏览器在新标签打开，`<a>` 携带 `target="_blank" rel="noopener noreferrer"`。

### 3.5 前端信息架构

- 群聊「群信息」右侧面板顶部保留群头像、群名与人数摘要，正文分为「成员 / 媒体与文件 / 设置」三个分段按钮（`aria-pressed`）：
  - 成员（默认标签，保持既有角色/邀请交互位置）：成员搜索与分组列表、群主/管理员任免与移除、按 `invitePolicy` 展示的邀请好友表单、邀请自己的智能体（含数据告知勾选）。
  - 媒体与文件：图片/文件/链接三个子标签分页展示；图片 3 列缩略图点击直接打开应用内 `ImageLightbox` 灯箱，文件通过授权下载链接下载（服务端校验后 302 到私有对象存储）。
  - 设置：群头像预览与上传/恢复默认（仅 `canEditInfo` 显示操作按钮，上传走 `uploadAttachment(file, undefined, "avatar")` 后再 PATCH 绑定）；可编辑群名称与群公告表单（不可编辑者显示只读群公告卡与权限说明）；群权限两组原生 radio 单选（仅 `owner/admin` 渲染可交互 radio，普通成员看到当前策略文字摘要）。
- Bot 一对一私聊的详情抽屉保持 MS6-02 验收的「简介 / 权限与数据 / 会话偏好」三个标签，不受群三标签影响；所有新增文案集中在 `zh-cn.ts` 字典（`groupPanel`、`groupMedia`），不引入英文业务词。

## 4. 后果与替代方案回顾

- 默认 `admins` 保证既有群行为零变化；开启 `all` 后普通成员可邀请好友和改群资料，但仍不能任免管理员、移除他人（原有移除规则不变）或修改权限策略本身。
- 因不做外链抓取，链接条目没有网页缩略图/OG 标题，但换得了零 SSRF 攻击面、零出站超时拖慢接口、零第三方读取群聊链接时机隐私。未来若确需富链接预览，须先经维护者批准并实现带域名白名单/公网 IP 校验/禁重定向的出口抓取网关并另行 ADR。
