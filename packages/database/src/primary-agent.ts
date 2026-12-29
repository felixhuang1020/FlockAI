import {
  type AgentConfiguration,
  agentModelSchema,
  primaryBotPreset,
} from "@flockai/protocol"
import { and, eq } from "drizzle-orm"
import { ensureDirectConversation } from "./agent-template-create"
import type { Database } from "./index"
import { appendMessage } from "./message-write"
import { actors, agents, conversationMembers, users } from "./schema"

export type EnsurePrimaryBotResult =
  | {
      status: "ok"
      agentId: string
      conversationId: string
      created: boolean
    }
  | { status: "limit" }

/**
 * Idempotent lifetime-scoped primary bot ensure.
 * - Serializes per-owner via users row lock, backed by partial unique index on is_primary.
 * - Existing primary (including enabled=false) is returned untouched: never re-created, never re-enabled, never re-pinned.
 * - Only the first creation writes preset welcome message (no agent_runs) and pins owner's membership once.
 */
export async function ensurePrimaryBot(
  db: Database,
  params: {
    ownerUserId: string
    ownerActorId: string
    model: AgentConfiguration["model"]
  },
): Promise<EnsurePrimaryBotResult> {
  const { ownerUserId, ownerActorId, model } = params
  return db.transaction(async (tx) => {
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, ownerUserId))
      .for("no key update")

    const [existing] = await tx
      .select({ id: agents.id })
      .from(agents)
      .where(and(eq(agents.ownerId, ownerUserId), eq(agents.isPrimary, true)))
      .limit(1)

    if (existing) {
      const [actorRow] = await tx
        .select({ id: actors.id })
        .from(actors)
        .where(eq(actors.agentId, existing.id))
      if (!actorRow) throw new Error("Primary agent actor missing")
      const conv = await ensureDirectConversation(tx, ownerActorId, actorRow.id)
      return {
        status: "ok" as const,
        agentId: existing.id,
        conversationId: conv.id,
        created: false,
      }
    }

    const owned = await tx
      .select({ id: agents.id })
      .from(agents)
      .where(eq(agents.ownerId, ownerUserId))
    if (owned.length >= 100) return { status: "limit" as const }

    const [createdAgent] = await tx
      .insert(agents)
      .values({
        ownerId: ownerUserId,
        isPrimary: true,
        enabled: true,
        avatar: primaryBotPreset.avatar,
        color: primaryBotPreset.color,
        description: primaryBotPreset.description,
        configuration: {
          name: primaryBotPreset.name,
          instructions: primaryBotPreset.instructions,
          model: agentModelSchema.parse(model),
          quickPrompts: [...primaryBotPreset.quickPrompts],
        },
      })
      .returning({ id: agents.id })
    if (!createdAgent) throw new Error("Primary agent insert failed")

    const [actorRow] = await tx
      .insert(actors)
      .values({ type: "agent", agentId: createdAgent.id })
      .returning({ id: actors.id })
    if (!actorRow) throw new Error("Primary agent actor insert failed")

    const conv = await ensureDirectConversation(tx, ownerActorId, actorRow.id)
    await appendMessage(tx, conv, {
      senderActorId: actorRow.id,
      clientMessageId: crypto.randomUUID(),
      text: primaryBotPreset.welcomeMessage,
      format: "plain",
      status: "completed",
    })

    // Pin owner's own membership once on creation only; unpinning later is never overridden.
    await tx
      .update(conversationMembers)
      .set({ pinnedAt: new Date() })
      .where(
        and(
          eq(conversationMembers.conversationId, conv.id),
          eq(conversationMembers.actorId, ownerActorId),
        ),
      )

    return {
      status: "ok" as const,
      agentId: createdAgent.id,
      conversationId: conv.id,
      created: true,
    }
  })
}
