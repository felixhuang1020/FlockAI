# ADR 0014 — M8 可控记忆与人设版本

- 日期：2026-12-29
- 状态：已实现，并在隔离 PostgreSQL/Redis/RustFS 与可监听端口的本地环境通过全量单测、集成与 E2E；待维护者验收；未发布。
- 背景：M7.7 已支持创建新 Bot 的确认提案，M8 增加既有 Bot 的可控长期记忆及人设调整。维护者确认默认不将私有记忆发送群聊，记忆写入需本人操作或本人确认。

## 决策

- PostgreSQL 为唯一事实来源。迁移 `0016` 新增 `agents.memory_enabled`（默认 false）、`agent_memory_notes`；`0017` 新增 `bot_change_proposals` 和 `persona_versions`。旧 Bot 无需数据回填，原有会话、工具权限与人设保持不变。
- 每 Bot 最多 32 条记忆便签，每条 500 字。本人通过 API 手动添加、编辑和硬删除，可独立开启或关闭使用；关闭不删除存量便签。并发创建和接受提案走同一 Bot 行锁，防突破配额。权限从 agents.owner_id 推导，不信任客户端 ownerId。已停用 Bot 的本人仍可查看和删除记忆。
- Worker 在执行阶段按当前 lease、成员资格、canonical direct pair 及当前 memory_enabled 读取便签，不将记忆放入 run 配置快照。仅 Bot 与其拥有者本人的私聊可注入，群聊在数据库和 prompt 构建层双重排除。便签作为 JSON 序列化的不可信参考数据，最多占 contextBytes 的 1/4，不能授予任何工具权限。快速/智能模式皆可读取已显式开启的便签。
- `propose_bot_change` 是 harness 内建提案工具，仅智能协作模式下、本人和该 Bot 的一对一私聊可用；不在普通工具授权清单中。入队、Worker 注册、执行审计启动、持久化均检查权限及当前 lease。工具只接受 `{kind:"memory"|"persona", text}`，没有目标 Bot ID 或其他权限字段；只写待确认提案，绝不直接写便签或修改人设。记忆提案还要求记忆开关开启。
- 提案 24 小时有效，每 Bot 最多 32 个待确认项，按 run + 内容 hash 幂等。仅来源 run 正常完成后可供本人确认；过期、失败/取消 run 的草稿在后续读取/创建时清理文本。确认或忽略事务内消费提案并擦除正文，保留幂等墓碑。接受记忆提案会重新校验开关及容量。
- 人设提案保存来源 run 人设哈希；落库及确认时检查当前人设是否与来源一致，防止旧提案覆盖新编辑。接受只更新 configuration.instructions，保留模型、技能、身份及工具权限。普通编辑、提案确认、回滚均在事务中记录变更前版本，最多 50 个历史版本。主 Bot 固定管家规则仍由服务端拼接。人设用于私聊和群聊，因此界面明确提示不要含私人记忆或敏感信息。
- Bot 详情抽屉新增真实「记忆」「人设历史」标签，仅本人可见；记忆/人设提案在对应详情标签及正常完成的私聊回复下展示确认/忽略卡。中英文同步，普通安全提示不承诺历史模型请求可撤回。

## API

全部要求本人身份；写入沿用现有鉴权、Origin、限流和 body 校验；未知或非本人资源返回 404。输入错误 400；容量、过期、已关闭、版本冲突 409。

| 方法   | 路径（均以 /api/v1/agents/:id 开头）  | 功能               |
| ------ | ------------------------------------- | ------------------ |
| GET    | /memory                               | 开关和便签         |
| PATCH  | /memory                               | 设置 enabled       |
| POST   | /memory/notes                         | 新增 text          |
| PATCH  | /memory/notes/:noteId                 | 更新 text          |
| DELETE | /memory/notes/:noteId                 | 硬删除             |
| GET    | /change-proposals                     | 列出有效待确认项   |
| POST   | /change-proposals/:proposalId/accept  | 确认               |
| POST   | /change-proposals/:proposalId/dismiss | 忽略               |
| GET    | /persona-history                      | 当前人设与历史快照 |
| POST   | /persona-history/:versionId/rollback  | 恢复指定历史版本   |

## 数据生命周期及限制

删除便签意味着删除应用数据库中的该条便签，后续执行不再通过记忆加载；不逆转已经发送给模型的内容、聊天历史、已经读取的在途 run、数据库备份或供应商留存。无需保存敏感密码、密钥。禁止通过群聊或主动后台任务写入记忆。暂不做自动对话摘要、跨 Bot 记忆、跨会话历史检索或模型自动修改人设。

## 后续检索方案

维护者允许使用 PostgreSQL 的向量扩展。未来如明确需要语义检索，优先评估 PostgreSQL + pgvector，保持单库部署而非引入独立向量数据库；本切片的 32 条受控便签不依赖 embedding、pgvector 或额外供应商，未修改数据库镜像、未创建扩展或向量字段。扩展版本、embedding 供应商、索引、权限过滤、删除同步和成本需在实施前单独验证。

## 验收

单元、类型、格式、lint、构建与迁移差异检查已执行；完整结果见 ROADMAP M8。隔离 PostgreSQL 18.7、Redis 7.4.9、RustFS 1.1.0 下集成 92 项、E2E 21 项全部通过，其中包含用真实 Worker 驱动模型实际发起 `propose_bot_change` 的链路验证。GitHub CI、真实付费模型在线冒烟、正式许可证与发布仍未执行；不得直接在生产数据库应用未验收迁移。
