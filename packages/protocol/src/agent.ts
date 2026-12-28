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
