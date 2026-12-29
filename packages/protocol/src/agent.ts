import { z } from "zod"
import { agentProposalSchema } from "./proposals"
import {
  apiProtocolSchema,
  modelConnectionDtoSchema,
} from "./model-connections"

const modelIdPattern = z.string().regex(/^[\w.:/-]{1,120}$/)

export const agentModelSchema = z
  .discriminatedUnion("provider", [
    z.strictObject({
      provider: z.literal("openai"),
      model: modelIdPattern,
      modelConnectionId: z.uuid().optional(),
      apiProtocol: apiProtocolSchema.optional(),
    }),
    z.strictObject({
      provider: z.literal("anthropic"),
      model: modelIdPattern,
      modelConnectionId: z.uuid().optional(),
      apiProtocol: apiProtocolSchema.optional(),
    }),
    z.strictObject({
      provider: z.literal("openai-compatible"),
      model: modelIdPattern,
      modelConnectionId: z.uuid().optional(),
      apiProtocol: apiProtocolSchema.optional(),
    }),
    z.strictObject({ provider: z.literal("mock"), model: z.literal("local") }),
  ])
  .check((ctx) => {
    if (ctx.value.provider === "mock") return
    const protocol = ctx.value.apiProtocol
    const valid =
      !protocol ||
      (ctx.value.provider === "anthropic"
        ? protocol === "anthropic-messages"
        : protocol === "openai-responses" || protocol === "openai-chat")
    if (!valid) {
      ctx.issues.push({
        code: "custom",
        input: protocol,
        path: ["apiProtocol"],
        message: "Model protocol does not match provider",
      })
    }
  })

export const botTemplateSkillSchema = z.strictObject({
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(2000),
})
export type BotTemplateSkill = z.infer<typeof botTemplateSkillSchema>

export const templateSlugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(64)

export const agentRunModeSchema = z.enum(["quick", "smart"])
export type AgentRunMode = z.infer<typeof agentRunModeSchema>

export const agentConfigurationSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  instructions: z.string().trim().min(1).max(4000),
  model: agentModelSchema,
  runMode: agentRunModeSchema.optional(),
  sourceTemplateId: templateSlugSchema.optional(),
  sourceTemplateVersion: z.number().int().positive().optional(),
  skills: z.array(botTemplateSkillSchema).max(3).optional(),
  quickPrompts: z.array(z.string().trim().min(1).max(60)).max(4).optional(),
  isPrimary: z.boolean().optional(),
})

export const agentLimitsSchema = z.strictObject({
  contextBytes: z.number().int().min(256).max(32_000).default(8_000),
  outputTokens: z.number().int().min(64).max(4096).default(1024),
  totalTokens: z.number().int().min(512).max(128_000).default(32_000),
  steps: z.number().int().min(1).max(10).default(4),
  toolCalls: z.number().int().min(0).max(16).default(4),
  timeoutMs: z.number().int().min(100).max(180_000).default(60_000),
  dailyTokens: z.number().int().min(512).max(10_000_000).default(256_000),
  concurrency: z.number().int().min(1).max(8).default(2),
})

export const toolNameSchema = z.string().regex(/^[a-z][a-z0-9_.-]{0,79}$/)

export const retryAgentRunSchema = z.strictObject({
  confirmedTools: z.array(toolNameSchema).max(16).optional(),
})

export const submitAgentRunSchema = z.strictObject({
  agentId: z.uuid(),
  actorId: z.uuid(),
  conversationId: z.uuid(),
  triggerMessageId: z.uuid(),
})
export const agentJobSchema = z.strictObject({ runId: z.uuid() })
export const agentFailureSchema = z.enum([
  "ACCESS_REVOKED",
  "MODEL_FAILED",
  "NO_OUTPUT",
  "BUDGET_EXCEEDED",
  "TIMEOUT",
  "TOOL_FAILED",
  "WORKER_LOST",
  "MODEL_CONNECTION_UNAVAILABLE",
])
export type AgentFailure = z.infer<typeof agentFailureSchema>
export type AgentModel = z.infer<typeof agentModelSchema>

/**
 * Placeholder selection used when the owner has no model configured at all.
 * The Worker refuses to run it (MODEL_CONNECTION_UNAVAILABLE), so it can never
 * reach an external provider; it only marks "this bot has no usable model yet".
 */
export const noModelAgentModel = { provider: "mock", model: "local" } as const

export function isNoModelAgentModel(model: AgentModel): boolean {
  return model.provider === "mock"
}

export type AgentConfiguration = z.infer<typeof agentConfigurationSchema>
export type AgentLimits = z.infer<typeof agentLimitsSchema>
export type AgentRunInput = z.infer<typeof submitAgentRunSchema>

export const agentAvatarSchema = z.enum([
  "orbit",
  "spark",
  "leaf",
  "kite",
  "arch",
  "prism",
  "ripple",
  "peak",
])
export const agentColorSchema = z.enum([
  "clay",
  "fern",
  "fjord",
  "mauve",
  "ochre",
  "slate",
  "rose",
  "teal",
  "indigo",
  "olive",
])
export type AgentAvatar = z.infer<typeof agentAvatarSchema>
export type AgentColor = z.infer<typeof agentColorSchema>
export const agentSettingsSchema = agentConfigurationSchema.extend({
  avatar: agentAvatarSchema.optional(),
  color: agentColorSchema.optional(),
  description: z.string().trim().max(120).optional(),
  avatarAttachmentId: z.uuid().nullable().optional(),
  textStats: z.boolean(),
})
export const agentRecordSchema = agentSettingsSchema.extend({
  avatar: agentAvatarSchema,
  id: z.uuid(),
  actorId: z.uuid(),
  enabled: z.boolean(),
  isPrimary: z.boolean().optional(),
  createdByAgentId: z.uuid().nullable().optional(),
})
export const agentDirectorySchema = z.object({
  items: z.array(agentRecordSchema),
  models: z.array(agentModelSchema),
  contextBytes: z.number().int().min(256).optional(),
  connections: z.array(modelConnectionDtoSchema).optional(),
})
export const agentPeerSchema = z.object({
  id: z.uuid(),
  avatar: agentAvatarSchema,
  enabled: z.boolean(),
  color: agentColorSchema.optional(),
  quickPrompts: z.array(z.string().min(1).max(60)).max(4).optional(),
  isPrimary: z.boolean().optional(),
})

export const primaryBotPreset = {
  name: "小福",
  avatar: "spark" as const,
  color: "teal" as const,
  description: "你的专属主智能体，帮你梳理需求并推荐合适的智能体",
  instructions:
    "帮助用户梳理需求、澄清模糊目标，并优先推荐合适的内置智能体模板或协助整理新智能体的职责建议。",
  welcomeMessage:
    "你好，我是你的专属主智能体「小福」。你可以告诉我想要一个什么样的智能体助手，我会先帮你澄清需求并推荐合适的内置模板或职责方案；最终是否创建和发送任务都由你决定。",
  quickPrompts: ["帮我推荐合适的智能体模板", "帮我梳理一个助手的需求"],
} as const

export const primaryEnsureResultSchema = z.object({
  agent: agentRecordSchema,
  conversationId: z.uuid(),
  created: z.boolean(),
})
export type PrimaryEnsureResult = z.infer<typeof primaryEnsureResultSchema>
const toolExecutionStateSchema = z.enum([
  "running",
  "completed",
  "failed",
  "interrupted",
])
export const agentRunSummarySchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  agentId: z.uuid(),
  replyActorId: z.uuid(),
  triggerActorId: z.uuid(),
  agentName: z.string().min(1).max(80),
  triggerMessageId: z.uuid(),
  resultMessageId: z.uuid().nullable(),
  state: z.enum(["queued", "running", "completed", "failed", "cancelled"]),
  revision: z.number().int().nonnegative(),
  attempt: z.number().int().positive(),
  previousRunId: z.uuid().nullable(),
  output: z.string(),
  error: agentFailureSchema.nullable(),
  tools: z.array(
    z.object({
      id: z.uuid(),
      name: z.string().min(1).max(80),
      label: z.string().min(1).max(80),
      state: toolExecutionStateSchema,
    }),
  ),
  proposals: z.array(z.lazy(() => agentProposalSchema)).optional(),
})
export const agentRunListSchema = z.object({
  items: z.array(agentRunSummarySchema),
})
export const agentRunAuditSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  agentId: z.uuid(),
  replyActorId: z.uuid(),
  triggerActorId: z.uuid(),
  state: agentRunSummarySchema.shape.state,
  attempt: z.number().int().positive(),
  previousRunId: z.uuid().nullable(),
  model: agentModelSchema,
  allowedTools: z.array(toolNameSchema),
  confirmedTools: z.array(toolNameSchema),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  error: agentFailureSchema.nullable(),
  createdAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  tools: z.array(
    z.object({
      id: z.uuid(),
      name: z.string().min(1).max(80),
      label: z.string().min(1).max(80),
      state: toolExecutionStateSchema,
      createdAt: z.iso.datetime(),
      finishedAt: z.iso.datetime().nullable(),
    }),
  ),
})
export type AgentSettings = z.infer<typeof agentSettingsSchema>
export type AgentRunSummary = z.infer<typeof agentRunSummarySchema>
export type AgentRunAudit = z.infer<typeof agentRunAuditSchema>
