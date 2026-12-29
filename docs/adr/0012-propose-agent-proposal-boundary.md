# ADR 0012：`propose_agent` 主 Bot 专属提案工具与两段式创建隔离边界（MS7-02）

- 状态：已采纳（2026-12-29）
- 关联：[ADR 0011](./0011-primary-bot-lifecycle-and-identity.md)（主 Bot 平级身份与 `is_primary` 生命周期）、[ADR 0010](./0010-bot-profiles-skills-templates-and-rakazo-boundary.md)（技能/工具权限解耦与 Rakazo 参考边界）
- 范围：MS7-02（提案工具与提案表）。MS7-03 已把确认/调整/忽略接口与 `AgentProposalCard` 前端卡片落地，见 3.5 节；无模型确定性降级卡属 MS7-04。

## 1. 背景

M7.7 的「对话式建 Bot」与 Rakazo `spawn_bot` 的最大区别是**不让模型直接创建 Bot 并在后台立刻跑任务**，而是采用两段式：模型先在工具里产出一份待确认提案，用户在界面确认后由人类创建事务真正建 Bot。MS7-02 需要把第一步做扎实：

- 工具只能写入新表 `agent_proposals`（`pending`），绝不能触碰 `agents` / `actors` / `agent_tool_permissions` 或新起任何 `agent_runs`。
- 工具绝不能像 `text_stats` 那样进入普通工具授权表（否则普通 Bot 可通过权限编辑获得），群聊、他人私聊、非主 Bot 一律拿不到，且即便篡改 run 的 `allowed_tools` 快照伪造调用也会被服务端拒绝。
- 提案中的模型和 `toolNames` 不能绕过 `AGENT_MODELS` 目录、本人已启用模型连接与工具白名单。

## 2. 备选方案

- **`propose_agent` 是否放进 `defaultToolRegistry` / `agent_tool_permissions`**：A. 不放进默认注册表和授权表，走专用 harness 装配与 `startTool` 专用分支；B. 放进默认注册表再靠代码跳过权限检查。选 A——避免普通 Bot 的权限弹窗/下拉误显示或误授予该工具，授权模型保持单一事实（普通工具仍严格由 `agent_tool_permissions` 决定）。
- **参数语义错误处理方式**：A. 模型/工具名等白名单不通过时返回结构化拒绝结果 `{ ok: false, code, message }` 给模型继续对话、零落库；B. 直接抛异常使整轮 run 失败 `TOOL_FAILED`。选 A——模型偶发写错工具名或模型名不应让整个回复崩成失败态，结构化拒绝让模型能向用户解释并给出修正建议；硬权限伪造则由 `startTool`/`execute` 门禁直接拦截。
- **`sourceMessageId` 来源**：取 `agent_runs` 行自身的权威 `trigger_message_id`（工具执行内部从数据库读 run 行），绝不信任模型或外部传入的消息 ID。

## 3. 决策

### 3.1 数据表 `agent_proposals`（迁移 `0015_ms7_2_agent_proposals.sql`）

- 列：`id`（uuid 主键）、`owner_id`（`users.id` 归属用户，`ON DELETE CASCADE`）、`source_run_id`（`agent_runs.id` 来源 run，`CASCADE`）、`source_message_id`（`messages.id` 触发消息，`CASCADE`）、`payload jsonb`（经 `agentProposalPayloadSchema` 严格校验后的规范化提案）、`status`（`pending | accepted | dismissed | expired` 默认 `pending`，带 check 约束）、`created_agent_id`（可空，`agents.id`，`ON DELETE SET NULL`——仅未来确认创建后回填溯源）、`expires_at`（创建时刻 **+24 小时**）、`proposal_hash`（64 位 SHA-256 十六进制，带长度 check）、`created_at` 与 `updated_at`。
- 索引与约束：
  - 唯一索引 `(source_run_id, proposal_hash)`：同一来源 run 内内容完全相同的提案重试/重放只落一行，天然支持幂等返回原 `proposalId`；同一 run 中**不同**内容的多个提案仍可并存（验收测试覆盖同 run 两条不同提案与重复内容去重）。
  - `(owner_id, created_at)` 普通索引，支撑后续按归属用户查询与校验。

### 3.2 参数 Schema 与模型/工具白名单解析

- 共享契约在 `packages/protocol/src/proposals.ts`：
  - `propose_agent` 工具名常量 `proposeAgentToolName`；
  - 入参 `proposeAgentToolInputSchema`（`strictObject` 拒绝任何额外字段）：
    - `name` trim 后 1–20 字、`description` 1–120 字、`instructions` 1–2000 字；
    - `starterPrompt` 可选 ≤500 字（首条任务建议草稿，不落 messages、不自动发送）；
    - `templateId` 可选模板 slug；
    - `toolNames` 可选字符串数组 ≤16 项；
    - `model`（模型标识字符串，≤120 字）与 `modelConnectionId`（uuid）至少提供其一。
  - 规范化存储 `agentProposalPayloadSchema`：`model` 存解析后的标准 `AgentModel`（含解析后的 `provider`、`apiProtocol` 和可选 `modelConnectionId`），`toolNames` 去重排序，`starterPrompt` 缺省为 `""`。
- 模型候选解析顺序与约束（`resolveAndCreateProposal`）：
  1. 显式传了 `modelConnectionId`：必须命中 `model_connections` 表中 `id` 相等、`owner_id = 提案归属用户` **且 `enabled = true`** 的行——跨用户连接、他人连接或已停用连接一律拒绝（`PROPOSAL_MODEL_NOT_ALLOWED`）。模型名取入参 `model`（需符合模型标识格式）或省略时用连接的 `defaultModel`，解析出的模型快照保留该连接的 `modelConnectionId` 和 `apiProtocol`。
  2. 只传 `model` 字符串：先匹配调用方传入的服务端 `AGENT_MODELS` 公共目录（`PlatformModelCatalogEntry` 项，保留其 `apiProtocol`）；未命中目录时退而匹配本人**已启用**的 `model_connections.defaultModel`（命中则同样记录该连接的 `modelConnectionId` 与 `apiProtocol`）；两者都不命中返回 `PROPOSAL_MODEL_NOT_ALLOWED`，**绝不静默接受任意模型名或改用别的连接 Key**。
- `toolNames` 白名单：只能是 `proposalAllowedToolNames`（初期仅 `["text_stats"]`，单测断言其中每项都真实存在于 `defaultToolRegistry`）。编造工具名（如 `shell_exec`）甚至把 `propose_agent` 本身塞进 `toolNames`（防自复制链）都会返回 `PROPOSAL_TOOL_NOT_ALLOWED` 且零落库。`templateId` 若提供必须是 `findBotTemplate` 存在的内置模板，否则 `PROPOSAL_TEMPLATE_NOT_FOUND`。字段长度/格式或缺少模型参数返回 `PROPOSAL_INVALID_INPUT`。

### 3.3 主 Bot 本人私聊专用三层硬门禁

统一判据 `checkPrimaryOwnerDirectAccess`（数据库实时查询）同时满足：

1. `agents.is_primary = true` 且 `agents.enabled = true`；
2. 会话 `conversations.type = 'direct'` 且规范化的 `participant_low_id` / `participant_high_id` 恰好等于 `[ownerActorId, agentActorId]` 排序对（即**该主 Bot 与它归属用户的本人**的一对一私聊，他人与该主 Bot 的直聊也不符合）；
3. 触发消息的人类 `actorId` 正是该拥有者 `ownerActorId`；
4. 执行侧额外拒绝 `runMode = 'quick'`（快速回答档位维持零工具调用承诺）。

落到三层：

- **入队快照层**（`enqueueAgentRun`）：仅在 `runMode !== 'quick' && isPrimary` 且实时判据通过时才把 `propose_agent` 加入 run `allowedTools`。普通 Bot、群聊 @主 Bot、他人私聊与快速模式快照 `allowedTools` 都不含 `propose_agent`。
- **Worker 装配层**（`createAgentWorker`）：每次执行 run 时，只有当 `proposalContext`（`db` 与服务端模型目录）存在、`runMode !== 'quick'`、快照 `run.allowedTools` 含 `propose_agent` 且**本次执行时再次实时查询判据通过**时，才通过闭包构建绑定当前 `run.id` 的单次 `propose_agent` `ToolDefinition` 并组合进本次运行的 `ToolRegistry`。不满足条件时不仅不挂载进 `registry`，还会从传给 `executeAgent` 的 `allowedTools` 中显式过滤掉——模型在 `tools` 参数里根本看不到这个工具。无任何跨请求可变全局状态。
- **工具执行与落库层**：`createAgentRunStore.startTool` 为 `propose_agent` 设独立分支：除检查快照 `allowedTools` 与有效租约/会话权限外，必须在事务内再次实时通过 `checkPrimaryOwnerDirectAccess`；通过后写 `tool_executions` 审计行但**不查也不写 `agent_tool_permissions` 行**（普通工具分支保持原有 `canExecuteTool` + 权限表行双重校验不变）。随后 `resolveAndCreateProposal` 在自己的事务里从 `agent_runs` 读取权威 `trigger_message_id` 与运行信息并**第三次**实时复核门禁与全部白名单后才插入 `agent_proposals`。集成测试把非主 Bot/群聊 run 的 `allowed_tools` 用 SQL 篡改成 `["propose_agent"]` 后调用 `store.startTool` 仍返回 `undefined`（伪造调用在落审计行前即被拒），直接绕过 `startTool` 调 `resolveAndCreateProposal` 也返回 `PROPOSAL_FORBIDDEN` 且零落库。

### 3.4 可观测标签与验收边界

- `toolLabel("propose_agent")` 返回中文摘要「创建智能体提案」，现有 `AgentToolSummary` 胶囊正常展示工具执行状态而不暴露原始入参或敏感内容。
- MS7-02 完成后数据库已有真实 `pending` 提案记录（测试可查询验证），但前端尚未渲染确认卡片、尚无 `accept/dismiss` 接口——这些属于 MS7-03。因此工具结果文案与描述明确「待用户在界面确认后才创建」，不为尚未上线的按钮做虚假承诺。

### 3.5 确认闭环（MS7-03 已落地）

MS7-03 把 3.4 里留给下一阶段的「待用户确认」真正接上，边界不变，落地方式如下：

- **提案只由本人可见可操作**：`GET /api/v1/agent-proposals/:id`、`POST .../accept`、`POST .../dismiss` 一律先按 `owner_id = 当前认证用户` 取行，非本人（甚至不存在）统一返回 404 `AGENT_PROPOSAL_NOT_FOUND`，不泄露提案是否存在。
- **确认即走人类创建事务**：`acceptProposalRecord` 在单事务内锁提案行、复核状态与过期、**重新校验**模型候选与工具白名单（提案后连接可能被停用或删除），再调用与 `POST /agents` 完全相同的 `createAgentInTransaction`（锁 `users` 行、每用户 100 个配额、造型色板最少使用分配）。新建 Bot 恒为普通平级身份：`is_primary=false`、`created_by_agent_id` 仅溯源不授权管理权。新 Bot 的工具权限只来自服务端白名单（初期仅 `text_stats`），且用户只能**取消**勾选、不能新增。
- **并发与幂等**：提案行用 `for("update")` 锁定并以 `status='pending'` 条件更新为 `accepted`，12 路并发确认只会有一个 `created:true`，其余走幂等回放返回同一个 `agent.id`；提案状态与 Bot 创建同事务提交，不会出现「提案已接受但 Bot 没建」的中间态。
- **过期与忽略不可逆**：过期提案在读取与确认时都显示 `expired` 并拒绝创建；`dismiss` 幂等，忽略后再确认返回 409，且**不建任何 Bot**。
- **首任务只进草稿**：确认创建后 `starterPrompt` 只写入新 Bot 私聊的本地输入框草稿（`drafts[conversationId]`），必须由用户点「发送」才发起 run；服务端不会因为提案创建而自动发起任何模型调用。
- **调整后再建**：把提案预填进既有创建表单（`CustomBotDialog` 的 `prefill`），用户改名等调整后走原创建流程保存，保存完成即把提案置为 `dismissed` 并关闭卡片，不留悬空的可操作提案。
- **卡片呈现**：提案卡挂载在主 Bot 回复消息下方（与工具摘要同级），展示造型色板预览、名称、职责、模型中文标签、模板标识、可展开人设与「拟开启工具」勾选清单；`accepted` 态展示「已创建 · 去私聊」并幂等打开新 Bot 私聊。

## 4. 后果

- 普通 Bot 即便拥有者或管理员想手动授予 `propose_agent` 权限也做不到（不在默认工具注册表与权限白名单内，`resolveAllowedTools` 直接忽略）；主 Bot 本身在群聊、他人会话或快速档位下也无法获得。
- 提案表的 `pending` 数据由 MS7-03 的确认/调整/忽略接口消费，确认时**重新校验**模型候选与工具白名单（因为连接可能在提案后停用或被删除）——本设计在 `payload.model` 保留了解析后的 `modelConnectionId` 与 `apiProtocol` 正好支持严格复核。
