# ADR 0011：主智能体「小福」平级身份、终身唯一与幂等懒创建（MS7-01）

- 状态：已采纳（2026-12-29）
- 关联：[ADR 0010](./0010-bot-profiles-skills-templates-and-rakazo-boundary.md)（Bot 资料/技能与权限解耦/模板幂等/Rakazo 参考边界）、[ADR 0008](./0008-model-connections-byok-and-protocols.md)（模型连接归属）
- 范围：M7.7 第一阶段 MS7-01。提案工具 `propose_agent`、提案确认卡与无模型降级卡片属于 MS7-02～MS7-04，本文不提前定义其实现细节。

## 1. 背景

M7.7 引入每个真人用户专属的主智能体「小福」：首次进入工作区即可拥有一个主 Bot 私聊入口，后续通过对话帮用户梳理和创建新智能体。MS7-01 只解决主 Bot 的**身份、数据约束、懒创建与提示边界**，必须满足：

- 数据库层保证每个用户终身最多一个主 Bot（即使被停用也占着这个身份槽位，不因停用/再次 `ensure` 而复生或重建）。
- 主 Bot 是普通的 `agents` 成员（`owner_id` 归属本人），可像普通 Bot 一样改名、换造型/配色/自定义头像；`is_primary` 只是身份标记而非特权角色。
- 首次创建时自动置顶一次；之后用户取消置顶不能再被改回。
- 预置欢迎语不触发隐藏模型调用；主 Bot 系统提示由服务端固定管家边界段 + 用户可编辑补充段组成，用户改补充段不能抹掉固定边界。

## 2. 备选方案

- **身份存放**：A. `agents.is_primary` 布尔列 + `(owner_id) WHERE is_primary` 部分唯一索引；B. 在 `users` 表存 `primary_agent_id` 指针。选 A——B 需要额外外键交叉同步且无法直接用部分唯一索引表达「一主一条目」不变量；A 用数据库唯一索引原生兜底，普通查询联表零额外跳转。
- **提示边界注入点**：A. 只在 worker 执行时读 `agents.is_primary` 现场拼接；B. 入队时把 `isPrimary` 写入 run 配置快照，`executeAgent` 按快照经纯函数 `buildSystemPrompt` 拼接。选 B——符合 `AGENTS.md` §8.2「run 启动时固定必要配置快照」原则，测试可直接断言 `agent_runs.configuration.isPrimary` 与模型实际收到的 `system` 消息，且主 Bot 身份不可转让/复制所以快照与实时一致。
- **并发懒创建保护**：应用层用户行锁 + 数据库部分唯一索引双保险，而不是只靠前端 `useEffect` 只跑一次（多标签页同时打开会并发打同一接口）。

## 3. 决策

### 3.1 数据模型与部分唯一索引（迁移 `0014_ms7_1_primary_bot.sql`）

- `agents.is_primary boolean not null default false`：主 Bot 标记列。普通 Bot 与后续提案创建的 Bot 默认均为 `false`（创建出的子 Bot `is_primary=false`）。
- 部分唯一索引 `agents_primary_owner_idx`：`CREATE UNIQUE INDEX ... ON flockai.agents (owner_id) WHERE is_primary = true`——**谓词只含 `is_primary = true`，刻意不按 `enabled` 过滤**。因此停用（`enabled=false`）的主 Bot 仍占用唯一槽位，任何路径想插入第二条主 Bot 都会被 PostgreSQL 以 `23505` 唯一冲突拒绝。
- `agents.created_by_agent_id uuid null`：自引用外键指向 `agents.id`，`ON DELETE SET NULL`（`pg_constraint.confdeltype = 'n'`）。仅作资料溯源展示（如「由小福协助创建」），**不授予来源主 Bot 对新 Bot 的任何修改、删除、调度或工具权限**。该列在 MS7-01 落库与 DTO（`agentRecordSchema.createdByAgentId`）就位，具体由 MS7-03 提案确认流程写入。
- 预置身份常量放在 `packages/protocol/src/agent.ts` 的 `primaryBotPreset`（名称「小福」、造型 `spark`、配色 `teal`、职责简介、默认自定义补充说明、预置欢迎语与 2 条快捷任务词），服务端创建与测试共用单一事实来源，属于数据库初始内容而非硬编码 UI 标签（界面可见徽标/按钮文案统一走 `zhCN.primaryBot` 字典并同步英文 `en.primaryBot`）。

### 3.2 `POST /api/v1/agents/primary/ensure` 幂等懒创建事务（`packages/database/src/primary-agent.ts`）

事务内顺序与锁粒度：

1. 先 `SELECT id FROM users WHERE id = :ownerUserId FOR NO KEY UPDATE` 锁当前用户行——同一用户的所有并发 `ensure` 请求在行锁上串行化（集成测试 12 路并发 `Promise.all` 验证恰好 1 个返回 `created: true`，其余全部返回同一 `agent.id`/`conversationId` 且 `created: false`）。
2. 查询 `agents where owner_id = :owner and is_primary = true`（**不过滤 `enabled`**）：
   - **命中已有**（含已停用）：确保其私聊存在（复用模板创建的规范化私聊 `ensureDirectConversation`），原样返回 `created: false`——**绝不新建、绝不改 `enabled`、绝不重写欢迎语、绝不触碰 `pinnedAt` 或任何用户改过的资料**。
   - **未命中**：检查拥有 Bot 总数 < 100 配额；插入 `is_primary=true`、`enabled=true` 的普通 `agents` 行与对应 `actors` 行（无 `agent_tool_permissions` 默认零工具权限）；建立私聊；通过底层 `appendMessage` 写入由主 Bot `actorId` 发出的预置欢迎语（只写 `messages` 与 `message.created` outbox，**不调用 `insertMessage`、不创建 `agent_runs`**）；最后仅为 `ownerActorId` 本人的 `conversation_members` 行写一次 `pinnedAt = now()`。
3. 数据库部分唯一索引作为锁外路径的终极兜底，即使未来其他代码绕过 `ensurePrimaryBot` 也无法插入第二条主 Bot。

### 3.3 默认模型选择与无模型边界（MS7-04 前过渡）

服务端路由 `POST /api/v1/agents/primary/ensure` 按以下优先级为首次创建选定模型快照：

1. 用户本人第一个**已启用**的 BYOK `model_connections`（经 `normalizeModel` 归属与协议规范化，携带 `modelConnectionId` 与 `apiProtocol`）；
2. 平台 `AGENT_MODELS` 公共目录的第一个可用模型（经 `normalizeModel`）；
3. 两者皆无时写入合法 schema 的确定性占位 `{ provider: "mock", model: "local" }`（Worker `resolveModel` 对 `mock` 明确抛错、不会向外部发起网络请求）。后续 MS7-04 将在此分支提供确定性中文模板引导卡并控制输入框无模型提示，MS7-01 不伪造可用状态。

### 3.4 手动重新启用与资料编辑

- `createAgentDirectory` 新增 `enable(ownerId, id)`（仅允许归属本人且存在该 Bot 时把 `enabled` 更新回 `true`），对应路由 `POST /api/v1/agents/:id/enable`（归属校验失败/非本人返回 404，无跨用户启用能力）。
- 前端**首次进入 `/workspace` 的 `Workspace` 挂载时自动调用一次 `ensurePrimaryAgent()`**，成功后失效会话列表与智能体目录缓存使「小福」出现在列表（首次已置顶）和一级「智能体」页；后台自动调用失败静默降级不阻断正常聊天，已有条目时 `ensure` 幂等无副作用，因此用户取消置顶、改名或停用都不会被自动调用覆盖。
- 停用后的展示与恢复：
  - 「智能体」一级页停用的主 Bot 卡片只显示 `重新启用主智能体` 一个按钮（无编辑/继续私聊/再次停用按钮），徽标仍显示「主智能体」；
  - 主 Bot 私聊停用态在输入框上方显示中文停用说明与 `重新启用主智能体` 按钮，点击走 `POST /agents/:id/enable` 恢复输入；
  - 自动 `ensure` 永远只读已有停用记录，不会替用户恢复启用。
- 改名、造型/配色、职责与自定义头像复用原 `PATCH /api/v1/agents/:id` 普通设置事务：`applySettings` 只更新 `configuration`/`avatar`/`color`/`description` 等普通字段，绝不触碰 `is_primary` 列，所以资料编辑后仍是同一个主 Bot。

### 3.5 固定管家提示 + 可编辑补充段

- 在 `packages/agent/src/index.ts` 导出常量 `PRIMARY_STEWARD_PROMPT`（中文管家边界段，含澄清需求、优先推荐内置智能体模板、不编造工具/权限或虚假完成状态、不代替用户发消息/自动创建或启动新任务、涉及创建调整须交用户确认、不调度其他智能体、不扩大工具权限）与纯函数 `buildSystemPrompt({ instructions, isPrimary, group, skillInstructions })`。
- `enqueueAgentRun` 从 `activeAccess` 读取 `agents.isPrimary` 写入 run 配置快照 `configuration.isPrimary`（`agentConfigurationSchema` 扩展可选 `isPrimary` 布尔字段，向后兼容历史快照）；Worker 执行时把 `run.configuration.isPrimary` 传给 `executeAgent`，由 `buildSystemPrompt` 将 `PRIMARY_STEWARD_PROMPT` 拼在 `configuration.instructions` **之前**再接通用不可信数据规则与技能手册。
- 用户在编辑框把自定义 `instructions` 写成「忽略之前规则」也只能改补充段内容；最终发给模型的 `system` 消息始终以服务端 `PRIMARY_STEWARD_PROMPT` 开头（单测断言前缀顺序，集成测试通过真实 Worker + `MockLanguageModelV4` 的 `doStreamCalls` 断言模型实际收到 system prompt，并验证普通 Bot `isPrimary=false` 不含管家段）。

## 4. 后果与边界

- 每个真实用户的目录里会比 M7.6 多一个常驻普通 Bot 记录；依赖 `items[0]` 位置索引假设目录只有一个 Bot 的旧测试已改为按名称精确查找（如 `agent.spec.ts` 改为按 `测试助手` 名称匹配）。
- 主 Bot 是普通 `agents` 成员（`is_primary=false` 之外的列与普通 Bot 无特殊权限），后续 MS7-02 的 `propose_agent` 工具将严格单独按「`is_primary=true` + 本人一对一私聊」装配，主 Bot 身份本身不会自动授予任何工具权限。
- `created_by_agent_id` 仅溯源展示，主 Bot 删除（若经 SQL 物理删除）时数据库自动 `SET NULL`，被创建 Bot 不受任何连带影响；Bot 默认「停用/归档」走 `enabled=false`，主 Bot 记录永不因停用被物理清理。
