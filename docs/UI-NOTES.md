# Teamily AI UI & Feature Reference Notes (Explored 2026-12-28)

Reference for FlockAI frontend design/implementation. Screenshots, design tokens JSON saved alongside this file in `/tmp/teamily-ref/`.
Note: screenshots & proprietary assets are reference-only, do NOT commit them to git. Project AGENTS.md requires original visual identity/code (no copying proprietary assets or brand).

## 0. Files in /tmp/teamily-ref/

- `design-tokens-light.json`, `design-tokens-dark.json`: complete CSS custom properties from `:root` (incl. Tailwind v4 theme vars, nv-_, kit-_ design tokens).
- `01-chat-personal-agent.jpg`, `02` (not saved by helper, scroll-top also visible in `34`/`03`): Personal Agent welcome chat.
- `03-composer-plus-menu.jpg`: composer `+` popover.
- `04-agent-mode-menu.jpg`: Agent mode popover (Auto / Instant / Agentic).
- `05-header-more-menu.jpg`, `06-details-drawer-ai.jpg`: Agent right-side detail drawer (AI tab).
- `07-details-drawer-history-loaded.jpg`: 聊天记录 tab (search + sub-tabs 全部/消息/作品/照片和视频/文件/云文档).
- `08-details-drawer-settings.jpg`: 设置 tab (简介、消息免打扰、自动翻译、翻译语言、邀请好友、清空聊天记录).
- `09-group-chat.jpg`: Group chat (stacked avatars, `+` invite button, bot sender avatar/name above bubble, embedded HTML Artifact iframe card with 全屏预览, centered system invite line).
- `10-message-hover-toolbar.jpg`: Hover bubble -> floating icon toolbar on right of bubble (emoji smiley, quote reply, `...`).
- `11-message-more-menu.jpg`: `...` opens quick reaction pill bar (👍❤️😂😮🥹😡👌 + `...`) + menu (回复, 问 AI, divider, 转发, 置顶, 选择消息, divider, 举报, 删除[red]).
- `12-at-mention-popup.jpg`: `@` popup: top pills `@ 所有人`, `@ 所有智能体`; `成员` header; rows with avatar, name, green `AI` pill on right for agents. Also shows composer active state (sparkles wand, block icon, Auto▾, Emoji, green circle ↑ send button replacing mic).
- `13-group-info-panel.jpg`: Group right drawer (yellow banner, avatar cluster, name + edit pencil, "1 位好友 · 6 个 Agent", 6 round buttons: 自动化/机器人, 排行榜奖杯, 语音, 视频, 加人, 搜索; tabs: 成员 / 排行榜 / 聊天记录 / icon; 成员·7 grouped `Agent · 6` with rows avatar + name + bot icon + `Agent` subtitle + `>` or `...`, and `人员 · 1` with role badge `群主`).
- `14-sidebar-create-menu.jpg`: Sidebar `+` menu: 创建智能体, 新建群组, 添加联系人, 创建 Artifacts, 创建自动化, 创建第三方智能体 ›, 发起视频会议, 加入视频会议, 积分中心.
- `15-sidebar-filter-menu.jpg`: Sidebar filter menu: 全部 (active green + check), 智能体, 未读, 提及, 个人, 群组.
- `16-sidebar-search.jpg`: Sidebar search mode: back arrow inside input, green focus ring, tabs 全部/作品/联系人/群组/智能体/›; grouped results (智能体 with 查看全部匹配 ›, 群组 with "7 members", 作品 horizontal colored thumbnail cards with MD badge + title, 云文档 with date).
- `17-user-menu.jpg`: Bottom-left avatar menu (wide ~280px popover): profile card (avatar, name, email + copy icon, > link 我的主页), 创建团队 green card ($24/seat), Free 套餐 card (5 小时窗口 & 每周上限 thick green progress bars, 剩余 100%, reset time), rows 创作赚钱 (0.00 $CASH), 积分中心 (1 CREDIT ?) + 输入邀请码 pill, 套餐与账单, Teamily Agent 渠道, 应用连接器, 新手引导, 帮助 ›, 所有设置, 退出登录 (red), social icons X/LinkedIn/Discord footer.
- `18-settings-modal.jpg` + `19-settings-general.jpg`: `/settings` route. Left settings nav (title 设置, search 搜索设置, groups: 账号 [账号, 我的帖子], 偏好与安全 [通用, 外观, 语言, 隐私设置, 快捷键], 套餐、账单与用量 [套餐与账单, 用量, 兑换码, 教育优惠认证], 创作者与奖励 [创作赚钱, 积分中心], AI 与智能体设置 [运行时, 技能密钥, 应用连接器, Teamily Agent 渠道, Agent API], 帮助与关于). Account form: centered col (~710px), big round avatar with camera badge + 更换头像, 公开信息 (昵称 14/30, Teamily ID with 剩余 2 次修改, 个人简介 0/80, 标签 0/5 chip input 按回车添加), 详细信息 (性别 select, 所在地, 网站), 人生目标 (仅你自己可见: 健康与身心/财务目标/职业发展/兴趣爱好/家庭与关系/效率/其他 textboxes), disabled 保存 button, 私密信息 (邮箱, 删除账户, 退出登录).
- `20-settings-appearance.jpg`: 主题 preview cards 4-up (浅色 / 深色 with moon icon / 自动 with moon icon / 跟随系统 with monitor icon), radio label under each, green border on selected card.
- `21-settings-runtime.jpg`: Sub-tabs 运行时 / 连接; Teamily 云端 card (Teamily 云端 Agent, green 可用 status), Teamily Computer [Pro] card (托管云端计算机 尚未配置, 即将推出 button), 本地 AI amber warning card (尚未连接桌面设备, 三步完成连接 numbered green squares, download Mac Apple silicon / Intel / Windows cards).
- `22`/`23-agents-loaded.jpg`: `/discover?tab=agents` (智能体 main nav). Full-width page (no 352px sidebar). Top-left text tabs 智能体 / AI 团队; top-right search pill "搜索智能体……" + green gradient pill "+ 创建我的智能体". Category pills horizontally scrollable with `>` arrow (全部, Apex Hunt, Bug Bounty, Content Creation, Customer Support, Data Analysis, Design, Education, Engineering, Finance, IT & Security, Investment, Legal...). Creator dropdown `创建者： Teamily AI ▾`. 3-col grid of horizontal cards: pastel circle line-art avatar, bold name + 2-line desc, white bordered "聊天" pill on right.
- `24b-ai-teams-loaded.jpg`: AI 团队 tab: button becomes "+ 创建我的 AI 团队", search "搜索 AI 团队……". Team cards: small lowercase category label, bold title, 1-line desc, outlined tag chips row, bottom row overlapping 4 mini avatars + `+1` circle + white pill "创建" button.
- `25b-create-dialog-loaded.jpg`, `26-create-dialog-artifacts.jpg`, `27-create-dialog-teams.jpg`: Clicking 创建我的智能体 opens near-fullscreen modal "创建任何内容" (24px margins, radius ~24px, dimmed backdrop, X top-right, centered segmented control Artifacts | 智能体 | AI 团队). 智能体 tab: centered large rounded-24 prompt box "创建 AI 智能体..." with green "创建 →" pill bottom-right inside; below search + icon category pills + 3-col pastel template cards (uppercase category + 智能体 label, avatar, bold title, 3-line desc). Artifacts tab: prompt box "创建作品..." with inner chips (网页, @ 智能体), 8 big colored circle icon buttons (网页, 文档, 幻灯片, 表格, 图片, 视频 [PLUS badge], 音乐, 3D), 综合精选 87 4-col cards (preview + Website tag pill, title, creator + 详情). AI 团队 tab: search 搜索智能体团队... + icon categories + team templates.
- `28b-automation-loaded.jpg`: 自动化 nav -> `/discover?tab=agents&section=automations`. Title 自动化 (bold + green underline), right search "搜索自动化…", category pills 我的自动化 / 工作 / 生活 (grid, briefcase, home icons). 3-col cards with pale mint circle icon on top, bold title, 1-line desc (会议提醒+准备, 每日工作简报, 竞品/行业监测, 专家团队研究, 制作演示文稿/报告, 搭建网页/工具, 拆解并分配任务, 以我的口吻回复, 投资/市场研究, 推进目标, 收件箱整理与跟进, 跨时区接力).
- `29b-discover-loaded.jpg`: 发现 nav -> `/discover` community feed. Top-left search "搜索动态、创作者……", top-right tabs 关注 / 动态 (active underline). Categories: 全部(refresh), 热门, 网页, 小游戏, 图片, 音乐, 幻灯片, 视频, 3D 作品, 短剧, 文章, 教程, 看板, 行情, 小程序, 效率, 娱乐, AI 与科技, 美容... Centered floating reward pill "最多赚取 7 CREDITS". 4-col grid of cards: large preview image with white "网页" pill top-right, bold 1-2 line title, bottom row avatar + username + green circle `+` follow button + heart like count right.
- `30b-space-loaded.jpg`: 资料空间 `/space`. 3-column: rail 72px + second sidebar ~248px + main. Second sidebar: header 资料空间 + collapse icon; segmented pill toggle 作品 / 记忆 (green dot); full-width green gradient `+ 新建 ▾` button; search box; vertical radio list 全部作品, Websites, 文档, 媒体, 消息, 会议 (selected row light green bg); bottom tree `创建者 我 ▾` + 查看全部 with doc tree items. Main: top tabs 全部 (green pill) / 我创建的 / Agents 创建的 / 收藏, right 筛选, grid/list segmented switch, bell icon. Cards: type icon + label top-left, bookmark + `...` top-right, big preview (or 1/3 carousel with ‹ ›), bold title, bottom 更新于 date + 打开来源会话 bubble icon + 发送到聊天 paper-plane icon.
- `31-space-new-menu.jpg`: 新建 menu items: 用智能体创建任何内容 (sparkles), 云文档 (blue doc), 白板 (purple pen), 上传 (upload).
- `32-space-memory-tab.jpg`: Memory mode in `/space`: sidebar search "搜索主题......", filter row 全部 3 | 更新 (badge) | 标签 ▾; nav items 总览, 我的资料, 下一步行动, 我的作品, 我的会议, collapsible folders (Getting Started 3) with wiki docs (title + green dot "新" + date + #hashtags); bottom card 自动整理未开启 + 升级开启. Main area is knowledge graph canvas ("单击查看 · 双击打开 · 悬停预览") + right panel tabs 话题亮点 / 最近更新. Free-plan modal pops: 你的记忆已停止更新.
- `33-dark-mode-chat.jpg`: Dark theme chat (deep charcoal-green surfaces).
- `34-principal-architect-chat.jpg`: Real AI conversation. User green bubble right (no avatar), AI white bubble left (avatar + name above). Green `↗` follow-up task link rows above user bubble. AI bubble bottom footer bar: lock icon "AI 内容翻译是 Plus 专属功能" + 升级 + X. Fade mask at bottom of scroll area above composer.
- `35-chat-list-context-menu.jpg`: Conversation right-click menu: 置顶对话, 标记为未读, divider, 删除对话 (red).
- `36-new-group-dialog.jpg`, `36b-new-group-ai-team-tab.jpg`: New group modal (~880px wide, radius 20px): title 新建群组 + X; subtitle 搜索好友和智能体，添加到群里; segmented pills 自定义群组 / AI 智能体团队; custom tab = 2-col (left: search 搜索好友或智能体, checkbox sections 智能体 N with 由 xxx 创建 subtitle and 好友 N; right: 输入群组名称（可选）✏️ button, 成员 N, empty state icon + text); footer hint 至少添加一位人员或一个智能体 + 取消 / 创建群组 (disabled). AI team tab: subtitle 从模板创建 AI 团队，非常适合一人公司, 群组名称 input, All category pill, 2-col 模板 list / 团队成员 0 list, footer 取消 / 创建.
- `37-add-contact-dialog.jpg`: Add contact modal (~440px wide, radius 20px): title 添加联系人 + X; 分享你的链接 (gray pill URL + invite code chip H5579S with copy icon, white circle copy button right); 通过邮箱、手机号 或 TEAMILY ID 添加 (input + 搜索 button); 二维码 (white rounded card with QR + green logo center + 保存 download pill below).
- `38-restored-initial-chat.jpg`: Final restored state (light mode, Personal Agent selected, video cards colorful gradients).

## 1. Core Layout & Measurements (Light Theme, viewport 1671x941 CSS px)

- Overall background: subtle radial mint atmosphere (`--kit-atmosphere: radial-gradient(ellipse at 8% 92%,#e8f3ec 0,transparent 52%),#fafbfa`), chat wallpaper `--chat-wallpaper: linear-gradient(to top right, color-mix(in srgb, #087c45 8%, #fff) 0%, #fff 60%)`.
- Left app rail: `--nv-rail-width: 72px` (screenshot shows slim ~72px visual column with rounded floating frosted shell, margin ~8-12px, rounded ~24px). Actually rail + sidebar + main have an inset floating-card look ("pane" style with rounded corners ~24px and soft shadows, gap ~8px `--nv-sheet-gap`).
- Chat sidebar: `--kit-list` / `--nv-list-width: 352px`, resizable separator ("调整侧边栏宽度"). Selected item bg `--highlight-conversation: #ddf3e5` (rounded ~12px). Group section headers: pin icon + `置顶 · N` + chevron; chat icon + `对话 · N` + chevron. Collapsible.
- Conversation item layout: avatar ~48px (agent gets tiny green bot badge bottom-right of avatar; official agent Teamily Agent gets green verified check badge on name; groups get 2x2 mini-avatar cluster + small group icon next to name). Name bold (14-15px) truncated, right timestamp gray (`12/16/26` or `周日`), below 1-line gray preview text.
- Top of chat sidebar: filter icon button (`≡`), rounded gray search pill `搜索`, green soft circle `+` button.
- Bottom of chat sidebar: promo banner card (年终特惠 with countdown timer, close X), task reward card (gift icon, 最多赚取 12 CREDITS, 查看我的任务, close X).

## 2. Exact Bubble & Typography Specs

- Font: `"Lato", "Lato Fallback", "Apple Color Emoji", ...` (Chinese falls back to system PingFang SC / sans).
- Body text color: `#182b23` (`--text-primary`). Secondary: `#56665c`. Tertiary/muted: `#5c6d63`. Disabled/icon quiet: `#9aaba0`.
- User bubble:
  - bg `#c3e6d0` (`rgb(195,230,208)`), text `#182b23`, NO border, NO avatar shown beside it, aligned right.
  - border-radius: `24px 12px 24px 24px` (small corner at top-right = 12px, rest 24px).
  - padding `12px 16px`, font `16px / 24px`.
- AI / peer bubble:
  - Avatar (~36-40px circle) on left; sender name above bubble (16px medium, `#182b23`).
  - bubble bg `#fff`, border `1px solid #eef2ef` (`--border-subtle`), radius `12px 24px 24px` (small corner top-left), padding `12px 16px`, font `16px/24px`, subtle shadow (`0 1px 2px #2847350a`).
  - Markdown: bold section headers (16-18px), green bullets, generous spacing. Follow-up suggestions rendered as green `↗` link rows below.
- Message row container: padding `2px 8px`, radius `16px` on hover.
- Date pill centered: bg `#e9efeb` (`--date-pill-bg`), text `#607268` (`--date-pill-text`), rounded pill, 12-13px. System notices centered gray/green 13-14px with clickable member names.

## 3. Brand Colors & Design Tokens (Light)

- Primary brand green: `#087c45` (`--brand-500`, `--color-primary`, `--action-primary`); hover `#066a3b`; active `#0a4f2f`; green-900 `#0a4f2f`.
- Primary fill gradient: `linear-gradient(180deg,#0b8249 0%,#087c45 100%)` (hover `#087c45` -> `#066a3b`).
- Primary shadow: `inset 0 1px 0 #ffffff24, 0 1px 2px #06482a33, 0 4px 12px -4px #087c4559`.
- Soft greens: brand-50 `#eef8f2`, brand-100 / action-tonal / highlight-conversation `#ddf3e5`, brand-200 `#c3e6d0` (user bubble), brand-300 `#95d0ad`, brand-400 `#56b283` or `#42d982` (nv-brand-product).
- Surfaces: bg-main `#fff`, bg-card `#fff`, bg-surface / gray-50 `#f6f8f5`, bg-subtle / gray-100 / action-secondary `#eef2ef`, gray-200 / border-main `#dde6e0`, gray-300 `#c9d5cd`, canvas `#eef2ef`.
- Radius tokens: xs 8px (nv-radius-xs) / 4px (radius-xs), sm 8-12px, md 12px, lg 16px, xl 20-24px, card 16px, dialog 20px, panel 24px, composer 32px (`--kit-radius-composer: 32px`), pill 999px.
- Shadows:
  - resting/card: `0 1px 2px #2847350a, 0 6px 18px -10px #2847351f`
  - floating / popover: `0 0 0 .5px #2847351a, 0 1px 2px #2847350d, 0 12px 32px -14px #28473530`
  - overlay/modal: `0 2px 6px #2847350f, 0 24px 64px -20px #28473547`
  - focus halo: `0 0 0 3px #c3e6d0`
- Glass / frosted materials (`--kit-glass-*`, `--nv-glass-*`): backdrop blur 44-56px + saturate(1.15-1.8), semi-transparent white gradient `#fafcfbbd` -> `#f0f5f394`, grain noise SVG overlay at 8.5% alpha, inner top highlight inset shadow. Used heavily on rail, sidebar panes, headers, popovers, composer, modals.
- Motion tokens: durations 70ms (xs), 140ms (sm), 240ms (md/base), 320ms (lg), 480ms (xl); easings `cubic-bezier(.4,.1,.2,1)` (standard), `cubic-bezier(.2,.2,.2,1)` (out/enter), spring stiffness 300 damping 32.
- Icon sizes: sm 16px, md 20px, lg 24px; stroke width `1.75` (strong 2.25).
- Typography scale tokens (all Lato):
  - display: `700 28px/36px`
  - title: `700 22px/30px`
  - heading: `700 18px/26px`
  - body-strong: `700 16px/24px`
  - body: `400 16px/26px`
  - body-sm: `400 14px/22px`
  - label: `700 13px/18px`
  - caption: `400 12px/16px`

## 4. Composer Details

- Outer rounded bar at bottom with margin (~20px sides), radius 32px (`--kit-radius-composer`), frosted white surface, soft border/shadow. Scroll fade mask above it.
- Editor: TipTap ProseMirror (`div.tiptap.ProseMirror`, min-h-6).
- Idle left: `+` (创建) button. Right: `Auto ▾` mode selector, smiley Emoji button, mic 语音消息 button.
- Typing state: `@` triggers mention popup; extra wand/sparkles button & block icon appear; right-most mic replaced by solid green circle send button with white up-arrow `↑`.
- `+` popover sections:
  - 快捷操作: 上传, 会议纪要, 录屏 / 技能, 连接器, 语音转文字
  - 创建 (探索更多 ›): 8 icon grid 网站(blue), 文档(dark), 幻灯片(orange), 表格(green), 图片(purple), 视频(pink, Plus tag), 音乐(purple), 3D 模型(cyan)
  - 自动化 (全部自动化 ›): 会议提醒+准备, 每日工作简报, 专家团队研究, 推进目标（演示文稿、发...）
  - 上下文: 记忆, 调取
- Mode popover (模式): Auto (由系统自动选择最合适的模式, default selected green tint + check), Instant (快速直接回复), Agentic (自主规划并多步骤完成任务).

## 5. Key Navigation & Routes Observed

- 聊天: `/chat` (3-pane: rail 72 + list 352 + chat)
- 智能体: `/discover?tab=agents` (tabs 智能体 / AI 团队)
- 自动化: `/discover?tab=agents&section=automations`
- 发现: `/discover` (tabs 关注 / 动态)
- 资料空间: `/space` (作品 / 记忆 segmented toggle)
- 我: `/profile/<userId>?source=me`
- 所有设置: `/settings`
