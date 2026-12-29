import {
  type ProposeAgentToolInput,
  type ProposeAgentToolOutput,
  proposeAgentToolInputSchema,
  proposeAgentToolOutputSchema,
  proposeAgentToolName,
} from "@flockai/protocol"
import { defineTool } from "@flockai/tools"

export function createProposeAgentToolDefinition(
  execute: (input: ProposeAgentToolInput) => Promise<ProposeAgentToolOutput>,
) {
  return defineTool({
    name: proposeAgentToolName,
    label: "创建智能体提案",
    description:
      "为用户生成一个待确认的新智能体提案（只写入提案记录，绝不直接创建智能体或启动任何新任务，必须由用户在界面确认后才会真正创建）。name≤20字、description≤120字、instructions≤2000字、starterPrompt≤500字（建议用户首条手动发送的任务草稿）；model 填用户可用模型标识，或传 modelConnectionId 与可选模型名使用本人已启用的模型连接；templateId 可选关联内置模板；toolNames 只能从服务端允许白名单（text_stats）中选择，不能编造工具名。",
    risk: "side-effect",
    timeoutMs: 5_000,
    idempotent: true,
    inputSchema: proposeAgentToolInputSchema,
    outputSchema: proposeAgentToolOutputSchema,
    execute: (input) => execute(input),
  })
}
