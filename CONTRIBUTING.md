# 贡献指南（CONTRIBUTING）

感谢关注 FlockAI。本文与 [AGENTS.md](./AGENTS.md)、[ROADMAP.md](./ROADMAP.md) 一起构成贡献流程约定。AGENTS.md 是工程与架构约束的唯一权威来源。

## 1. 行为与协作底线

- 先讨论再动手：涉及重大架构、数据库破坏性迁移、认证/隐私策略、新模型供应商或外部高权限工具、许可变更的提案，先在 GitHub Issue 中说明目标、方案与风险，得到维护者确认后再实现。
- 不提交未经审阅的 AI 生成代码：贡献者应理解并测试自己提交的代码，对正确性、安全性与许可兼容性负责。
- 独立原创：不复制第三方产品专有界面、代码、图标或截图，不依赖逆向工程或私有 API。

## 2. 环境准备

- Bun `1.4.5`（唯一包管理器与后端运行时，禁止提交 npm/pnpm/yarn 锁文件）。
- Docker Engine 与 Docker Compose v2（运行 PostgreSQL 18.7、Redis 7.4.9、RustFS 1.1.0）。
- Git。

```bash
git clone https://github.com/felixhuang1020/FlockAI.git
cd FlockAI
bun install --frozen-lockfile
test -e .env || cp .env.example .env
```

按 `.env.example` 填写本地 `POSTGRES_PASSWORD` 与 URL 编码后的 `DATABASE_URL`，并用 `openssl rand -hex 32` 生成 `BETTER_AUTH_SECRET`。随后启动依赖、执行迁移与存储初始化：

```bash
docker compose up -d --wait postgres redis rustfs
bun run db:migrate
bun run storage:init
```

需要本地跑通 AI 私聊或群协作时，在 `.env` 配置 `AGENT_MODELS`（可选模型清单）并在运行 Worker 的环境配置 `OPENAI_API_KEY` 或 `ANTHROPIC_API_KEY`，另开终端执行 `bun run dev:worker`。真实模型调用会消耗对应供应商额度，须由操作者自行决定。

## 3. 分支与提交

- 从 `main` 切出短小分支，例如 `feat/attachment-preview`、`fix/ws-reconnect`。
- 提交信息遵循 Conventional Commits：`feat`、`fix`、`refactor`、`docs`、`test`、`chore`，以英文简明描述动机。
- 一个 PR 聚焦一个垂直变更，不混入无关格式化或大规模重写。
- 不要提交 `.env`、真实密钥、聊天数据、备份目录（`backups/`）、IDE 目录、`docs/UI-NOTES.md` 或 `/tmp` 参考截图等未授权第三方资料。

## 4. 代码与测试要求

- TypeScript strict；不使用未解释的 `any`、非空断言、`@ts-ignore`；外部输入一律 `unknown` + Zod 校验。
- 文件名 kebab-case；React 组件 PascalCase；内部包只通过公开 exports 导入。
- 遵守依赖方向：`web → sdk/protocol/ui/shared`，`server → im/auth/database/protocol`，`worker → agent/tools/im/database/protocol`；禁止循环依赖。
- 修复 bug 先写能复现问题的失败测试；新功能补齐对应层级测试：
  - 单元：`bun run test`（协议、策略、上下文、纯函数逻辑）。
  - 集成：`bun run test:integration`（真实 PostgreSQL、Redis 和 RustFS；测试库必须是回环地址上的 `flockai_test`）。
  - 端到端：`bun run test:e2e`（Playwright Chromium，串行执行以保护共享 outbox）。
- UI 不得伪造已发送、已读、工具执行或运行成功状态；权限必须服务端复核。

### 本地完整检查清单

在提交 PR 前运行并如实报告未执行项：

```bash
bun install --frozen-lockfile
bun run typecheck
bun run lint
bun run format:check
bun run test
bun run build
```

涉及数据库、队列、实时事件或附件的变更，还必须按 [README.md](./README.md#本地验收环境) 启动隔离的 PostgreSQL/Redis/RustFS，执行 `bun run test:integration` 和 `bun run test:e2e`。真实模型冒烟测试默认不运行，由维护者显式启用。

## 5. 迁移与协议变更

- Schema 变更通过 `bun run db:generate` 生成 Drizzle SQL，人工审查后再提交 `packages/database/drizzle` 与快照。不得修改已在共享环境应用过的迁移文件。
- 破坏性变更、删除列/表或不可逆迁移必须单独提案并说明回滚/前向修复路径。
- `packages/protocol` 的 Zod schema 是协议单一事实来源；新增字段优先向后兼容，并同步更新 `@flockai/sdk`、文档和测试。
- 重要架构决策在 `docs/adr/` 新增 ADR（编号递增），记录背景、备选方案、决定、后果和回滚方式。

## 6. Pull Request 流程

1. 使用清晰的 PR 标题（建议与 Conventional Commits 一致）并在描述中关联 Issue。
2. 描述中列出：实现内容、数据库/环境变量/兼容性影响、实际运行的验证命令与结果（未运行的写明原因）、剩余风险。
3. 确保 CI（typecheck、lint、format、单元测试、构建、重复迁移、PostgreSQL/Redis/RustFS 集成测试、健康检查）通过。
4. 维护者完成代码与安全审查后合并。版本标签和 GitHub Release 只由维护者在发布审批后创建（见 ROADMAP M7-07）。

## 7. 安全漏洞

请勿通过公开 Issue 披露可利用的安全漏洞细节，按 [SECURITY.md](./SECURITY.md) 的私密渠道报告。
