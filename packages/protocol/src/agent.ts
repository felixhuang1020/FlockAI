import { z } from "zod"

export const agentModelSchema = z.discriminatedUnion("provider", [
  z.strictObject({
    provider: z.literal("openai"),
    model: z.string().regex(/^[\w.-]{1,100}$/),
  }),
  z.strictObject({
    provider: z.literal("anthropic"),
    model: z.string().regex(/^[\w.-]{1,100}$/),
  }),
  z.strictObject({ provider: z.literal("mock"), model: z.literal("local") }),
])

export const agentConfigurationSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  instructions: z.string().trim().min(1).max(4000),
  model: agentModelSchema,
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
])
export type AgentFailure = z.infer<typeof agentFailureSchema>
export type AgentConfiguration = z.infer<typeof agentConfigurationSchema>
export type AgentLimits = z.infer<typeof agentLimitsSchema>
export type AgentRunInput = z.infer<typeof submitAgentRunSchema>

export const agentAvatarSchema = z.enum(["orbit", "spark", "leaf"])
export const agentSettingsSchema = agentConfigurationSchema.extend({
  avatar: agentAvatarSchema,
  textStats: z.boolean(),
})
export const agentRecordSchema = agentSettingsSchema.extend({
  id: z.uuid(),
  actorId: z.uuid(),
  enabled: z.boolean(),
})
export const agentDirectorySchema = z.object({
  items: z.array(agentRecordSchema),
  models: z.array(agentModelSchema),
})
export const agentPeerSchema = z.object({
  id: z.uuid(),
  avatar: agentAvatarSchema,
  enabled: z.boolean(),
})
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
