import {
  type BotChangeInput,
  type BotChangeOutput,
  botChangeInputSchema,
  botChangeOutputSchema,
  proposeBotChangeToolName,
} from "@flockai/protocol"
import { defineTool } from "@flockai/tools"

export function createBotChangeToolDefinition(
  execute: (input: BotChangeInput) => Promise<BotChangeOutput>,
) {
  return defineTool({
    name: proposeBotChangeToolName,
    label: "智能体变更提案",
    description:
      "仅在拥有者明确表达希望长期记住一项信息或调整当前智能体人设时提出建议。kind=memory 提议新增一条不含密码/密钥的记忆便签（最多500字，需已启用记忆）；kind=persona 提议替换当前智能体的自定义人设全文（最多4000字；人设也用于群聊，不应将私密便签或敏感内容复制到人设）。只生成待确认草案，绝不直接写入记忆、修改权限或人设，用户必须在界面确认。不可修改其他智能体或承诺已保存。",
    risk: "side-effect",
    idempotent: true,
    timeoutMs: 5000,
    inputSchema: botChangeInputSchema,
    outputSchema: botChangeOutputSchema,
    execute,
  })
}
