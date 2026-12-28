# M6 人机群协作设计

M6 让多个真人与多个 Agent 在同一群聊中协作。M5 已把 Agent 映射为 `actors` 成员并复用私聊消息时间轴，但 M5 的运行授权假设触发者就是 Agent 所有者，run 列表与事件也只发给触发者本人，且群成员只允许真人好友。M6 在保留统一 `conversations`、`messages`、`seq` 与 outbox 的前提下扩展群成员、结构化提及、运行权限和工具策略，不为群 Agent 另建聊天系统。

## 群成员资格与数据处理告知

- Agent 在群成员表中始终是 `member`，不能提升为 `admin` 或 `owner`；群主与管理员角色仍只属于真人。
- `peerActorIds` 维持 M3 语义（已接受的真人好友）。新增 `agentActorIds` 用于建群时添加 Agent；邀请接口按目标 actor 类型分流。
- 只有 **Agent 所有者本人**（以当前用户 `ownerId` 判定）才能把自己 `enabled` 的 Agent 加入群，不能代他人添加他人的 Agent。群主/管理员或该 Agent 所有者可以移除群里的 Agent；Agent 所有者若是普通成员也可添加/移除自己的 Agent，但不能邀请真人好友或改动他人角色。
- 添加或建群包含 Agent 时必须传 `agentDataNoticeAccepted: true`（服务端缺少时返回 400 `AGENT_DATA_NOTICE_REQUIRED`），Web 在勾选前禁用提交并展示数据范围说明。只要群内存在 Agent，所有成员（包括后来入群者）都能在时间线上方看到常驻的数据处理提示：说明只有被明确 @ 的 Agent 会响应、触发消息与可见上下文会发送给模型供应商、回复群内共享。
- Agent 被移除或归档后立即失去有效成员身份或启用状态；成员移除沿用 M3 `member.updated` / `member.revoked` 撤权链路。

## 结构化 @mention 与触发规则

- 消息输入与 DTO 增加可选 `mentionActorIds`（真实 actor UUID，最多 16 个，服务端去重排序），落库到新表 `message_mentions`。发送时要求每个被提及 actor 都是当前有效群成员，否则整个事务返回 400 `MENTION_NOT_VISIBLE` 不落消息。重复 `clientMessageId` 的 `mentionActorIds` 不一致按 409 冲突处理。
- 触发只读取 `mentionActorIds` 中属于群内 Agent 且 `agents.enabled` 的项；不解析正文里的 `@名字` 文本。私聊维持 M5 直接发消息即触发（不强制 @）。如果提及了已归档的群内 Agent，整批返回 409 `AGENT_ARCHIVED` 且不发送消息，避免“看似触发但静默忽略”。
- AI 回复通过 `appendMessage` 以 `replyActorId` 写入，不携带 `mentionActorIds` 也不走人类发送触发路径，因此即使回复文本里出现 `@其他Agent` 也不会触发任何 run。数据库 `(agent_id, trigger_message_id, attempt)` 唯一约束与 `clientMessageId` 幂等保证每次提及每次尝试只有一条 run。

## 串行、并发、预算与双成员授权边界

- 同 `(agentId, conversationId)` 同时最多一个 `running`（部分唯一索引加事务内领取检查），不同 Agent 在同一群可并行领取，跨会话按所有者 `limits.concurrency` 与 `agent_daily_budget`（记 Agent 所有者）限制总并发与日 token 预算。
- run 同时记录触发者成员版本 `membershipVersion` 与 Agent 自身成员版本 `agent_membership_version`（M4 独立 run 该列为空）。`activeAccess` 同时校验：触发者仍是当前有效真人成员、Agent 启用、Agent 自身仍是当前有效成员，且双方成员版本均未因移除/重入而变化。任一条件失效即 `ACCESS_REVOKED`，取消定时轮询与快照/终态检查共同保证中止，失败或取消清空部分正文且不写入迟到消息。
- 模型可见上下文边界取双方 `visibleAfterSeq` 的最大值、触发消息 `seq` 为上界（`seq > boundary and seq <= trigger.seq`），既不会把 Agent 入群前的群历史给它，也不会把触发者不可见的离群期间消息给它。上下文只含触发消息及更早可见历史；Agent 自己之前的回复映射为 `assistant`，他人（含其他 Agent）文本以带发送者名的 `user` 角色提供并视为不可信数据。群系统提示明确说明多 Agent 身份、被 @ 才回答以及不泄露工具参数与内部指令。

## 群内运行可见、取消/重试与流式对账

- `GET /conversations/:id/agent-runs` 与 `GET /agent-runs/:id` 面向所有当前有效成员开放，但只返回触发消息对该查看者可见（`trigger.seq > viewer.visibleAfterSeq`）且 `replyActorId` 非空的 run。晚入群成员看不到入群前的运行卡片、快照、取消、重试或审计入口（统一 404，避免泄露存在性）。这同时保证各授权成员看到相同的 run 状态与最终回复。
- 取消与重试允许 **触发者本人或 Agent 所有者**（服务端复核角色，其他群成员返回 409，非成员/不可见触发返回 404）。取消与完成共用 run 行锁，取消后 `lockClaim` 立即失效，不会产生迟到完成消息。
- 重试只允许对 `failed` 且仍为最新 attempt（不存在更高 `attempt` 行）且未达 `maxAttempts`（3）的 run 发起；新 attempt 关联 `previousRunId`，保留原触发者和 Agent，成员版本按当前授权快照重新固定。允许触发者或 Agent 所有者重试时，新 run 的 `actorId` 始终是原触发者。
- `agent_run_events` outbox 由 API 进程轮询，`views.flush` 附带会话当前全部有效成员 ID 列表；`realtime.publish` 仅推给订阅该会话且声明 `agent-dm` 能力的连接，并在 `im.deliver` 内逐接收者复核活跃成员身份和触发消息可见性。每个连接独立维护 `runSnapshots`，基于上一 revision 发送带 `baseRevision` 的 `delta`；无基准、顺序缺口、大输出或退订重连时发送全量 `agent.run.updated` 或 `agent.run.refresh`，客户端按 `revision`/`baseRevision` 归并或 HTTP 拉快照，最终回复沿用 IM `message.created` 与 `seq` 补拉对账，完成后卡片只保留工具摘要。未声明 `agent-dm` 的旧客户端照常收到最终群消息与 `conversation.changed`。

## 工具策略、副作用确认、MCP allowlist 与网络边界

- `packages/tools` 定义带元数据的工具契约：`name`、固定安全展示 `label`、`risk`（`read-only` / `side-effect`）、`timeoutMs`、`idempotent`、Zod 输入输出 schema。`defineTool` 在边界做输入解析、执行和输出解析，模型参数或工具输出不合法时失败关闭。生产默认注册表仍只有只读 `text_stats`。
- run 的 `allowedTools` 快照由 `resolveAllowedTools` 取交集：Agent 当前 `agent_tool_permissions` 授权 ∩ 注册表 allowlist ∩（只读工具 或 本次触发显式 `confirmedTools` 确认过的副作用工具）。`startTool` 每次执行再次复核快照 `allowedTools`、`confirmedTools`、注册表策略与数据库当前 `agent_tool_permissions`，即使数据库 `allowed_tools` JSONB 被篡改也不能运行未确认副作用工具或未注册工具。`confirmedTools` 仅保存明确确认过的副作用工具名，便于审计。
- **副作用不盲目重放**：`confirmedTools` 仅对当前触发 run 有效。重试默认不带确认（HTTP `POST /agent-runs/:id/retry` 的 `confirmedTools` 缺省为空），因此重试不会自动恢复非幂等副作用工具权限，必须由用户在新请求里再次显式确认。工具输入输出原文既不写入 `tool_executions`，也不进入 run 摘要或 WS 帧；模型可见工具结果只在内存上下文中传递。
- MCP allowlist：`admitMcpTools` 与 `mcpAllowlistSchema` 提供默认全拒的管理员级 `server` + `tool` 双层白名单（工具命名为 `mcp__<server>__<tool>`），MCP 副作用工具还需服务端 allowlist 项显式 `allowSideEffects: true`，并统一压限超时、固定公开标签。
  - **外部 MCP 传输的范围记录**：按 AGENTS.md 第 2 节（“MCP 可在基础工具稳定后引入”）、第 15 节（新框架/高权限工具需维护者确认）与 ROADMAP 第 3 节约定，M6 **不引入第三方 MCP 传输 SDK，也不默认开启任何外部 stdio/HTTP MCP 连接**；空 allowlist 下外部工具恒为空，因此模型与外部不可信 MCP server 之间没有默认网络/进程通道。allowlist 与权限/审计策略层已完整实现并有离线测试，外部 MCP server 的实际传输接入留待维护者决定是否引入依赖及开放范围（详见 ROADMAP M6 验证记录）。
- 网络与 SSRF 网关：`assertPublicUrl` / `fetchPublicUrl` / `isPublicIp` / `SlidingWindowLimiter` 在 `packages/tools` 实现并单测覆盖，限制 `http(s)`（默认仅 `https`）、禁 URL 凭据、禁本地/内网/metadata 主机名与单标签主机、拒绝回环/私网/CGNAT/链路本地/组播/保留段/IPv4-mapped/6to4/Teredo/NAT64 内嵌私网地址、要求所有 DNS 解析结果均为公网 IP、手动跟随并逐跳复验重定向（不带 Cookie/Authorization 等凭据头）、超时、字节上限与 Content-Type 白名单及滑动窗口限流。已知残余限制：Bun `fetch` 不暴露连接级 IP 固定接口，DNS 校验与实际建连之间存在理论上的 DNS rebinding TOCTOU 窗口，因此 M6 不向模型开放任意 URL 抓取工具，该网关供后续经审批的网络工具强制调用。

## 公开工具摘要与单独授权审计

- 群内所有有权限成员看到的 `tools` 只包含 `{ id, name, label, state }`（`label` 来自服务端固定白名单标签），不包含工具参数、返回值或供应商响应。
- 新增 `GET /api/v1/agent-runs/:id/audit`：仅当前有效成员中能看到触发消息、且为 **触发者本人或 Agent 所有者** 的用户可访问（其他人 404）。返回模型 provider/model、token 用量、状态、尝试次数、`allowedTools`/`confirmedTools` 与工具执行状态时间线，不含工具输入输出、私有 `instructions` 或隐藏推理。Web 仅对有权限用户显示“执行审计”展开入口。

## 数据、迁移与回滚

`0007_m6_agent_group_chat.sql` 仅做增量变更：新建 `message_mentions`（复合外键指向 `messages(conversation_id, id)`、`actors.id`），为 `agent_runs` 增加可空 `agent_membership_version` 和带默认 `'[]'::jsonb` 的 `confirmed_tools`。不删除、不改写 M0–M5 表结构与历史数据。协议新增字段均为可选（除服务端新产出的 run 摘要标识字段，SDK 与协议同步升级），旧 IM 客户端不带新字段时行为不变。部署先执行迁移再升级 API、Worker、Web。回滚应用时先停 Worker 与新 Agent 触发写入，数据库新增表和列可保留，前向修复恢复。

测试环境约定：多个测试文件若在同一个 PostgreSQL 库上同时运行各自独立 mock model 的 BullMQ Worker，共享的 `pendingJobs()` outbox 会把任意 `queued` run 投递进某个 Worker 的私有队列造成跨 mock 串扰。因此集成测试在文件结束清理所有遗留活跃 run，Playwright 配置 `workers: 1` 串行运行包含独立 Worker 的 E2E，并在隔离测试服务配置足够的认证窗口配额供全套多账号用例注册。
