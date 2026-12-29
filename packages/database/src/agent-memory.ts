import {
  agentMemoryInputSchema,
  agentMemoryLimit,
  agentMemoryListSchema,
  agentMemoryNoteSchema,
} from "@flockai/protocol"
import { and, desc, eq, isNull, sql } from "drizzle-orm"
import type { Database } from "./index"
import type { Transaction } from "./message-write"
import {
  actors,
  agentMemoryNotes,
  agents,
  conversationMembers,
  conversations,
} from "./schema"

type Reader = Database | Transaction
const dto = (row: typeof agentMemoryNotes.$inferSelect) =>
  agentMemoryNoteSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  })

async function notes(db: Reader, agentId: string) {
  return db
    .select()
    .from(agentMemoryNotes)
    .where(eq(agentMemoryNotes.agentId, agentId))
    .orderBy(desc(agentMemoryNotes.createdAt), desc(agentMemoryNotes.id))
    .limit(agentMemoryLimit)
}

async function owned(db: Reader, ownerId: string, agentId: string) {
  return (
    await db
      .select({ id: agents.id, enabled: agents.memoryEnabled })
      .from(agents)
      .where(and(eq(agents.id, agentId), eq(agents.ownerId, ownerId)))
      .limit(1)
  )[0]
}

async function lockOwned(tx: Transaction, ownerId: string, agentId: string) {
  return (
    await tx
      .select({ id: agents.id })
      .from(agents)
      .where(and(eq(agents.id, agentId), eq(agents.ownerId, ownerId)))
      .for("update")
  )[0]
}

export function createAgentMemoryStore(db: Database) {
  return {
    async list(ownerId: string, agentId: string) {
      return db.transaction(async (tx) => {
        const row = await owned(tx, ownerId, agentId)
        if (!row) return undefined
        return agentMemoryListSchema.parse({
          enabled: row.enabled,
          items: (await notes(tx, agentId)).map(dto),
        })
      })
    },
    async setEnabled(ownerId: string, agentId: string, enabled: boolean) {
      const [row] = await db
        .update(agents)
        .set({ memoryEnabled: enabled })
        .where(and(eq(agents.id, agentId), eq(agents.ownerId, ownerId)))
        .returning({ id: agents.id })
      return !!row
    },
    async create(ownerId: string, agentId: string, text: string) {
      const input = agentMemoryInputSchema.parse({ text })
      return db.transaction(async (tx) => {
        if (!(await lockOwned(tx, ownerId, agentId)))
          return { status: "missing" } as const
        if ((await notes(tx, agentId)).length >= agentMemoryLimit)
          return { status: "limit" } as const
        const [row] = await tx
          .insert(agentMemoryNotes)
          .values({ agentId, text: input.text })
          .returning()
        if (!row) throw new Error("Memory record missing")
        return { status: "created", note: dto(row) } as const
      })
    },
    async update(
      ownerId: string,
      agentId: string,
      noteId: string,
      text: string,
    ) {
      const input = agentMemoryInputSchema.parse({ text })
      return db.transaction(async (tx) => {
        if (!(await lockOwned(tx, ownerId, agentId))) return undefined
        const [row] = await tx
          .update(agentMemoryNotes)
          .set({ text: input.text, updatedAt: sql`now()` })
          .where(
            and(
              eq(agentMemoryNotes.agentId, agentId),
              eq(agentMemoryNotes.id, noteId),
            ),
          )
          .returning()
        return row ? dto(row) : undefined
      })
    },
    async remove(ownerId: string, agentId: string, noteId: string) {
      return db.transaction(async (tx) => {
        if (!(await lockOwned(tx, ownerId, agentId))) return false
        const [row] = await tx
          .delete(agentMemoryNotes)
          .where(
            and(
              eq(agentMemoryNotes.agentId, agentId),
              eq(agentMemoryNotes.id, noteId),
            ),
          )
          .returning({ id: agentMemoryNotes.id })
        return !!row
      })
    },
  }
}

/** Only a live canonical owner/agent direct conversation may access private features. */
export async function ownerDirectBotAccess(
  db: Reader,
  input: { agentId: string; actorId: string; conversationId: string },
) {
  const [bot] = await db
    .select({ ownerId: agents.ownerId, memoryEnabled: agents.memoryEnabled })
    .from(agents)
    .where(and(eq(agents.id, input.agentId), eq(agents.enabled, true)))
    .limit(1)
  if (!bot) return undefined
  const [owner] = await db
    .select({ id: actors.id })
    .from(actors)
    .where(and(eq(actors.userId, bot.ownerId), eq(actors.type, "human")))
    .limit(1)
  const [agent] = await db
    .select({ id: actors.id })
    .from(actors)
    .where(and(eq(actors.agentId, input.agentId), eq(actors.type, "agent")))
    .limit(1)
  if (!owner || !agent || owner.id !== input.actorId) return undefined
  const [low, high] =
    owner.id < agent.id ? [owner.id, agent.id] : [agent.id, owner.id]
  const [conversation] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(
        eq(conversations.id, input.conversationId),
        eq(conversations.type, "direct"),
        eq(conversations.participantLowId, low),
        eq(conversations.participantHighId, high),
      ),
    )
    .limit(1)
  if (!conversation) return undefined
  const members = await db
    .select({ id: conversationMembers.actorId })
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, conversation.id),
        isNull(conversationMembers.removedAt),
      ),
    )
    .limit(3)
  if (
    members.length !== 2 ||
    !members.some((m) => m.id === owner.id) ||
    !members.some((m) => m.id === agent.id)
  )
    return undefined
  return bot
}

export async function ownerDirectMemory(
  db: Reader,
  input: { agentId: string; actorId: string; conversationId: string },
) {
  const bot = await ownerDirectBotAccess(db, input)
  return bot?.memoryEnabled
    ? (await notes(db, input.agentId)).map((row) => row.text)
    : []
}
