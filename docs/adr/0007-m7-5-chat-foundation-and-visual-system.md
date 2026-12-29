# M7.5 会话基本功、权限语义与原创视觉体系

M7 完成附件与容器部署底座后，维护者评审指出当前聊天体验离「WhatsApp 级即时通信基本功 + Grok Bot 式智能体体验」差距明显，且视觉与中英文文案混杂。M7.5 在不破坏 M1–M7 已验证的消息序号、幂等与成员可见边界的前提下，补齐会话偏好、消息预览、回应、撤回、转发、全文搜索、引用定位与系统通知，并重构原创视觉和中文文案字典。

## 迁移与 `seq` 稳定性

迁移拆分为 `0009_m7_5_chat_foundation.sql` 与 `0010_m7_5_outbox_check_sync.sql`，二者均为增量变更：

- `conversation_members` 新增可空 `pinned_at`、`archived_at` 与布尔 `is_muted`、`marked_unread`（默认 false）。**读游标 `last_read_seq` 仍然只允许前进**：「标为未读」通过独立 `marked_unread` 标志实现，再次调用 `read` 接口时清除该标志而不回退游标。
- `messages` 新增 `status`（`'completed' | 'recalled'`，默认 `'completed'`）、`recalled_at`（可空）与 `forwarded`（默认 false），带检查约束保证被撤回行必须 `recalled_at is not null and text = ''` 且 `recalled_at` 非空当且仅当状态为撤回。协议 `message.status` 扩展为 `'completed' | 'recalled'`（纯文本消息原有形状不变；`reply` 对象形状不变）。
- 新表 `message_reactions`：复合主键 `(message_id, actor_id, emoji)`、复合外键 `(conversation_id, message_id) -> messages(conversation_id, id)`、长度检查约束 1–16 字符，协议层进一步用 16 个固定常用表情白名单 `allowedReactionEmojis` 枚举校验，杜绝任意字符串注入回应区。
- 新表 `group_notices` 保存群创建、邀请、移除、群名/公告修改等系统动态（`id, conversation_id, boundary_seq, actor_id, type, text, created_at`）。**刻意不把系统通知写入 `messages` 表**：这样群成员邀请不会改变 `messages.seq` 的连续性、不会干扰 `visible_after_seq` 入群边界、不会让系统通知计入个人未读数或触发 Agent 运行。查询 `boundary_seq >= visible_after_seq`（因此建群时 `boundary_seq = 0` 的通知对原始成员可见、对后续入群者不可见），历史分页响应通过独立可选字段 `notices` 返回，客户端按 `boundarySeq` 插值合并到消息之间展示，WS 侧通过 `member.updated` / `conversation.changed` 触发补拉，断线重连由 HTTP 恢复一致。
- `outbox_events.type` 枚举与检查约束增加 `message.updated`、`reaction.updated`、`conversation.updated`（`conversation.updated` 映射到既有 `conversation.changed` 信封）。`attachments` 增加 `purpose`（`'chat' | 'avatar'`，默认 `'chat'`）。

## 消息预览与列表分页

- 会话列表查询以窗口函数取每个会话在查看者 `visible_after_seq` 之后的最新一条消息（含已撤回行以显示「消息已撤回」摘要），批量查附件得出类型标签（`[图片]`、`[文件] 文件名` 或文本前 90 字）；非成员或离群期间消息绝不进入摘要。`unreadCount` 排除撤回消息。`@我` 由未读提及子查询计算 `unreadMention`。
- 列表排序改为「未归档且置顶优先 → 置顶时间倒序 → 最后活跃时间倒序」，默认排除已归档会话（传 `archived=1` 时只看已归档）。偏好属于单个成员（A 置顶不影响 B），排序下传统时间游标分页不稳定，因此列表接口新增可选 `offset` 与响应 `nextOffset`（上限 5000），旧 `cursor`/`afterId` 参数继续兼容原有用法与 M2 测试。

## 撤回权限、时限与附件撤权

- 接口 `POST /conversations/:id/messages/:messageId/recall`：会话行 `FOR UPDATE` 锁内复核。发送者本人可在 `IM_RECALL_WINDOW_HOURS`（默认 72 小时，可配置范围 1–720）内撤回；群 `owner`/`admin` 可撤回群内其他成员的消息（管理员撤回不受发送者个人时限限制，但必须是当前有效管理成员）。非授权返回 403 `MESSAGE_RECALL_FORBIDDEN`，超窗返回 409 `MESSAGE_RECALL_EXPIRED`，对非成员/不可见消息统一 404。
- 撤回在同一事务中把消息置为 `recalled` 并清空 `text`、删除其 `message_mentions` 和 `message_reactions`、写 `message.updated` outbox。幂等：对已撤回消息重复调用直接返回成功且不重复广播副作用。
- **附件防绕过**：附件下载授权先检查绑定消息是否存在且 `status = 'completed'`——一旦消息被撤回，关联图片/文件下载对**包括上传者在内的所有人**返回 404，防止从旧消息 ID 直接下载被撤回的文件。Agent 上下文与引用目标查询只读取 `status='completed'` 的消息正文（`visibleReply` 同样过滤撤回状态）。

## 表情回应的按接收者个性化投递

- 接口 `PUT /conversations/:id/messages/:messageId/reactions` 接收 `{ emoji, active }`：复核当前成员、消息可见且未撤回；`active=true` 幂等插入，`false` 幂等删除，写 `reaction.updated` outbox（只带 `messageId`）。
- outbox 广播进入 `im.deliver` 时为**每个连接对应的查看者**单独计算 `{ emoji, count, reactedByMe }[]`，因此触发者收到 `reactedByMe: true`，其他群成员收到相同 `eventId` 但 `reactedByMe: false` 的同一事件；客户端按 `eventId` 去重并以服务端汇总结果覆盖本地乐观值。对非成员或被移除成员 `im.deliver` 不发帧。

## 转发附件独立所有权

转发接口 `POST /conversations/:targetId/messages/forward` 接收 `{ targetConversationId, messageIds }`（最多 20 条）：

- 先校验请求者是**目标会话**的当前有效成员；再逐条校验源消息对转发者本人**当前可见**（源会话有效成员且 `seq > visible_after_seq` 且未撤回）。不可见源放入响应 `failed`（`MESSAGE_NOT_VISIBLE`），其余可见源继续处理并明确返回成功数与失败明细，不静默假成功。
- 源消息带的附件通过服务端把字节从 RustFS 读出并写入**新的对象键** `attachments/<forwarderActorId>/<newUuid>` 并插入属于转发者的新 `ready` 附件行，再调用普通消息写入（`forwarded = true`，不携带源会话的 `replyToMessageId` 和源 `clientMessageId`）。这样新消息上的附件是独立对象、独立归属和独立下载 ACL：目标群成员能下载转发副本，但**不能**借此访问原会话的原附件 ID；如果后续撤回新消息只影响新副本对象。若消息落库失败则立即回收已克隆的临时附件记录与对象。
- 「仅自己删除」在 MVP 中**不提供假菜单项**：M7.5 只提供真实可用的「所有人可见撤回」，界面文案明确为「撤回」。

## 搜索、窗口定位与头像权限

- 全文搜索接口 `GET /conversations/:id/messages/search` 与全局 `GET /api/v1/search/messages` 使用参数化 `ILIKE` 并对 `%`、`_`、`\` 做转义（搜 `"100%"` 不会匹配 `"1000"`），过滤 `status='completed'` 且 `seq > visible_after_seq` 和当前有效成员身份，按 seq 倒序分页。历史接口增加可选 `aroundSeq` 返回目标序号前后的上下文窗口，前端全局搜索点击结果后通过 `jumpRequest` 选中会话并定位高亮；会话内引用块跳转在未加载原消息时按 `beforeSeq` 向前翻页合并缓存定位（最多 30 页），不改变 `reply` 协议结构。
- 个人头像走 `purpose='avatar'` 上传（服务层强制 `image/*` MIME 并通过既有图片魔数校验），调用 `POST /api/v1/me/avatar` 绑定后把 `users.image` 写为 `/api/v1/attachments/:id/download`。下载 ACL 规定 `purpose='avatar'` 的就绪图片对所有**已登录**用户可读（头像属于公开资料信息），匿名访问仍返回 401。`GET /me` 与 `PATCH /me` 返回一致的 `user.image` 字段。

## 原创视觉令牌、工具栏交互与中文文案门禁

- 移除原先直接取自参考笔记的 `#087c45`/`#182b23` 色值、`glass-pane` 毛玻璃模糊/大阴影和卡片套卡片布局，改为 FlockAI 原创海洋蓝 + 中性石板灰设计令牌（浅色画布 `#f4f5f7`、白色工作面、1px 分隔线；深色 `#0d1218`/`#121820`）。三栏改为贴边平铺（64px 导航栏、可键盘/鼠标调节 260–440px 宽度的会话列表、消息区），详情面板在桌面贴边停靠（1px 左边框）在移动端为抽屉。首页 `/` 按登录态服务端 302 跳转 `/workspace` 或 `/login`，健康检查卡移入 `/settings`「服务诊断」。开发态 Next DevTools 悬浮球关闭（`devIndicators: false`），避免遮挡左下角退出按钮。
- **悬浮工具栏 `onMouseDown={preventDefault}`**：工具栏位于气泡上方 `-top-9`，若 `mousedown` 时让浏览器默认聚焦按钮，可能触发滚动容器调整位置导致鼠标按下与抬起之间目标位移、`click` 事件丢失。在按钮上阻止 mousedown 默认聚焦可避免该问题，同时不影响键盘 Tab 可达、`focus-within` 显示工具条与点击回调。
- 所有组件的用户可见文案（含 JSX 文本、`placeholder`、`aria-label`、`title`）统一从 `apps/web/src/lib/i18n/zh-cn.ts` 读取；单元测试 `tests/unit/zh-cn.test.ts` 强制扫描所有 `.tsx` 禁止硬编码中文 label/JSX 文本，并校验 `zhCN` 值不出现白名单（`FlockAI`、`MB`、`Shift`、`Esc`、`ID`、`PDF` 及插值占位符）以外的英文词或 `Agent`/`Markdown`/`Actor` 字样。

## 打磨补充（2026-12-29，第二轮自检后）

1. **摘要与引用摘录纯文本化**：`packages/im/src/preview.ts` 的 `markdownToPlainText` 去除 `**`、反引号、标题/引用/列表前缀与链接语法；`previewOfRow` 对 `format === "markdown"` 的消息输出清洗后预览，`reply.excerpt` 同样清洗（不改变 `reply` 字段结构）。会话列表 DTO 新增群 `previewNames`（前 4 个当前成员显示名，SQL JSON 聚合子查询，无新增表字段/迁移），前端以原创 `GroupAvatar` 2×2 首字拼图渲染，聊天头部与详情面板同步使用；品牌 `FlockLogo` 统一为海洋蓝。
2. **菜单状态与移动端可达性**：会话右键菜单渲染时按 `item.id` 从最新查询缓存派生当前项，避免 mutation 后文案滞后；归档/标为未读菜单项随 `archived`/`markedUnread` 动态切换文案与提交值；移动端 500ms 长按（`touchstart`/`touchend`/`touchmove` 计时器，抑制紧随的 click）打开同一菜单。消息气泡通过 `<li>` 原生 `contextmenu` 监听在指针坐标弹出同一操作菜单。
3. **未读消息分割线**：进入会话后只在首次拿到 `myReadSeq` 时冻结一次「进入时读游标」（`initialReadBoundary`），每次渲染用 `firstUnreadSeqAtEntry` 推导当前缓存中第一条 `seq > initialReadBoundary` 且非本人发送的消息位置：既避免冷缓存旧消息导致提前捕获「无未读」，又保证停留期间不随已读上报或后续新消息移动；重新进入会话按新读游标重新计算。
4. **轻提示 Toast 与搜索/跳转体验**：撤回/转发/引用不可见等成功反馈改为右上角浮动 `role="status"` 轻提示（3 秒自动消失，定时器卸载清理），输入框底部只保留 `role="alert"` 错误提示。会话内搜索支持关键词 `<mark>` 切片高亮（无 HTML 注入）、Esc 关闭并还原焦点到搜索按钮、点击外部关闭。`aroundSeq` 窗口加载后以窗口最大 `seq` 作为 `coveredThrough` 后台 `catchUp` 拉齐尾部（`follow=false` 不抢滚动）。表情面板记录 `localStorage` 最近使用（最多 12 个，去重），打开/关闭时清空搜索词；文字格式按钮换用排版 `IconType` 图标。
5. **代理补齐与建群双栏**：`next.config.ts` 补齐 `/api/v1/search/:path+` 与 `/api/v1/me/:path+` rewrite（此前浏览器全局消息搜索与个人头像绑定会落到 Next 404）。建群 `<details>` 展开区改为 `sm:grid-cols-[1.15fr_1fr]` 双栏（左候选勾选、右群名+可移除已选标签+告知+提交），保留原有可访问名称以兼容 E2E。
