import { z } from "zod"
import {
  agentAvatarSchema,
  agentColorSchema,
  agentModelSchema,
  agentRecordSchema,
  templateSlugSchema,
  toolNameSchema,
} from "./agent"

export const proposeAgentToolName = "propose_agent"
// Server-side whitelist of tools a proposal may request for a new bot.
export const proposalAllowedToolNames = ["text_stats"] as const

export const proposeAgentToolInputSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(20),
    description: z.string().trim().min(1).max(120),
    instructions: z.string().trim().min(1).max(2000),
    model: z.string().trim().min(1).max(120).optional(),
    modelConnectionId: z.uuid().optional(),
    templateId: z.lazy(() => templateSlugSchema).optional(),
    toolNames: z
      .array(z.lazy(() => toolNameSchema))
      .max(16)
      .optional(),
    starterPrompt: z.string().trim().max(500).optional(),
  })
  .refine((value) => Boolean(value.model || value.modelConnectionId), {
    path: ["model"],
    message: "Model name or modelConnectionId is required",
  })
export type ProposeAgentToolInput = z.infer<typeof proposeAgentToolInputSchema>

export const agentProposalStatusSchema = z.enum([
  "pending",
  "accepted",
  "dismissed",
  "expired",
])
export type AgentProposalStatus = z.infer<typeof agentProposalStatusSchema>

export const agentProposalPayloadSchema = z.strictObject({
  name: z.string().min(1).max(20),
  description: z.string().min(1).max(120),
  instructions: z.string().min(1).max(2000),
  model: z.lazy(() => agentModelSchema),
  templateId: z.lazy(() => templateSlugSchema).optional(),
  avatar: z.lazy(() => agentAvatarSchema).optional(),
  color: z.lazy(() => agentColorSchema).optional(),
  toolNames: z.array(z.lazy(() => toolNameSchema)).max(16),
  starterPrompt: z.string().max(500),
})
export type AgentProposalPayload = z.infer<typeof agentProposalPayloadSchema>

const id = z.uuid()
const timestamp = z.iso.datetime()

export const agentProposalSchema = z.object({
  id,
  ownerId: z.string(),
  sourceRunId: id,
  sourceMessageId: id,
  payload: agentProposalPayloadSchema,
  status: agentProposalStatusSchema,
  createdAgentId: id.nullable(),
  createdAgentName: z.string().nullable().optional(),
  expiresAt: timestamp,
  createdAt: timestamp,
})
export type AgentProposal = z.infer<typeof agentProposalSchema>

export const proposeAgentToolOutputSchema = z.discriminatedUnion("ok", [
  z.strictObject({
    ok: z.literal(true),
    proposalId: id,
    status: agentProposalStatusSchema,
    expiresAt: timestamp,
  }),
  z.strictObject({
    ok: z.literal(false),
    code: z.string().min(1).max(80),
    message: z.string().min(1).max(400),
  }),
])
export type ProposeAgentToolOutput = z.infer<
  typeof proposeAgentToolOutputSchema
>

export const acceptProposalResultSchema = z.object({
  proposal: agentProposalSchema,
  agent: z.lazy(() => agentRecordSchema),
  conversationId: id,
  created: z.boolean(),
})
export type AcceptProposalResult = z.infer<typeof acceptProposalResultSchema>

export const dismissProposalResultSchema = z.object({
  proposal: agentProposalSchema,
})
export type DismissProposalResult = z.infer<typeof dismissProposalResultSchema>

export const acceptProposalInputSchema = z.strictObject({
  toolNames: z
    .array(z.lazy(() => toolNameSchema))
    .max(16)
    .optional(),
})
