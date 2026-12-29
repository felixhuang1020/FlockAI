import { z } from "zod"

export const agentMemoryLimit = 32
export const agentMemoryTextSchema = z.string().trim().min(1).max(500)
export const agentMemoryInputSchema = z.strictObject({
  text: agentMemoryTextSchema,
})
export const agentMemorySettingsSchema = z.strictObject({
  enabled: z.boolean(),
})
export const agentMemoryNoteSchema = z.object({
  id: z.uuid(),
  text: agentMemoryTextSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export const agentMemoryListSchema = z.object({
  enabled: z.boolean(),
  items: z.array(agentMemoryNoteSchema).max(agentMemoryLimit),
})
export type AgentMemoryNote = z.infer<typeof agentMemoryNoteSchema>

export const proposeBotChangeToolName = "propose_bot_change"
export const personaTextSchema = z.string().trim().min(1).max(4000)
// Provider tool schemas must have an object at the root. Conditional bounds
// are revalidated server-side even if a provider omits custom refinements.
export const botChangeInputSchema = z
  .strictObject({
    kind: z.enum(["memory", "persona"]),
    text: personaTextSchema,
  })
  .refine(
    (input) =>
      input.kind !== "memory" ||
      agentMemoryTextSchema.safeParse(input.text).success,
    {
      message: "Memory note must not exceed 500 characters",
      path: ["text"],
    },
  )
export const botChangeOutputSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), proposalId: z.uuid() }),
  z.object({ ok: z.literal(false), message: z.string() }),
])
export const botChangeProposalSchema = z.object({
  id: z.uuid(),
  runId: z.uuid(),
  kind: z.enum(["memory", "persona"]),
  text: z.string().min(1).max(4000),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
})
export const botChangeListSchema = z.object({
  items: z.array(botChangeProposalSchema).max(32),
})
export const personaVersionSchema = z.object({
  id: z.uuid(),
  instructions: personaTextSchema,
  createdAt: z.iso.datetime(),
  source: z.enum(["manual", "proposal", "rollback"]),
})
export const personaHistorySchema = z.object({
  instructions: personaTextSchema,
  items: z.array(personaVersionSchema).max(50),
})
export type BotChangeInput = z.infer<typeof botChangeInputSchema>
export type BotChangeOutput = z.infer<typeof botChangeOutputSchema>
