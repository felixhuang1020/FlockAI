import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  isNull,
  lt,
  type SQL,
  sql,
} from "drizzle-orm"
import type { Database } from "./index"
import {
  actors,
  conversationMembers,
  conversations,
  messages,
  outboxEvents,
  users,
} from "./schema"

type QueryDb = Pick<Database, "select">
export type MessageRow = typeof messages.$inferSelect

function directRows(db: QueryDb, actorId: string, filter?: SQL) {
  const peerId = sql<string>`case
    when ${conversations.participantLowId} = ${actorId} then ${conversations.participantHighId}
    else ${conversations.participantLowId} end`

  return db
    .select({
      id: conversations.id,
      type: conversations.type,
      peerActorId: actors.id,
      peerName: users.name,
    })
    .from(conversationMembers)
    .innerJoin(
      conversations,
      eq(conversationMembers.conversationId, conversations.id),
    )
    .innerJoin(actors, eq(actors.id, peerId))
    .innerJoin(users, eq(actors.userId, users.id))
    .where(and(eq(conversationMembers.actorId, actorId), filter))
}

export function listDirectRows(
  db: Database,
  actorId: string,
  limit: number,
  afterId?: string,
) {
  return directRows(
    db,
    actorId,
    afterId ? gt(conversations.id, afterId) : undefined,
  )
    .orderBy(asc(conversations.id))
    .limit(limit)
}

export async function insertDirect(
  db: Database,
  actorId: string,
  peerId: string,
) {
  const [low, high] = actorId < peerId ? [actorId, peerId] : [peerId, actorId]
  return db.transaction(async (tx) => {
    const [peer] = await tx
      .select({ id: actors.id })
      .from(actors)
      .where(eq(actors.id, peerId))
    if (!peer) return null

    const [created] = await tx
      .insert(conversations)
      .values({ participantLowId: low, participantHighId: high })
      .onConflictDoNothing({
        target: [
          conversations.participantLowId,
          conversations.participantHighId,
        ],
      })
      .returning({ id: conversations.id })

    if (created) {
      await tx.insert(conversationMembers).values([
        { conversationId: created.id, actorId: low },
        { conversationId: created.id, actorId: high },
      ])
      await tx
        .insert(outboxEvents)
        .values({ type: "conversation.created", conversationId: created.id })
    }

    const [row] = await directRows(
      tx,
      actorId,
      and(
        eq(conversations.participantLowId, low),
        eq(conversations.participantHighId, high),
      ),
    )
    if (!row) throw new Error("Direct conversation is missing its membership")
    return row
  })
}

export async function isConversationMember(
  db: Database,
  conversationId: string,
  actorId: string,
) {
  const [member] = await db
    .select({ actorId: conversationMembers.actorId })
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        eq(conversationMembers.actorId, actorId),
      ),
    )
  return member !== undefined
}

export function listMessageRows(
  db: Database,
  conversationId: string,
  limit: number,
  cursor: {
    beforeSeq?: string
    afterSeq?: string
  },
) {
  const { beforeSeq, afterSeq } = cursor
  const bound =
    afterSeq !== undefined
      ? gt(messages.seq, BigInt(afterSeq))
      : beforeSeq !== undefined
        ? lt(messages.seq, BigInt(beforeSeq))
        : undefined
  return db
    .select()
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), bound))
    .orderBy(afterSeq !== undefined ? asc(messages.seq) : desc(messages.seq))
    .limit(limit)
}

export async function insertMessage(
  db: Database,
  conversationId: string,
  actorId: string,
  input: {
    clientMessageId: string
    text: string
  },
) {
  return db.transaction(async (tx) => {
    // Serialize writes for this conversation, including retries of an existing id.
    const membership = tx
      .select({ actorId: conversationMembers.actorId })
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, conversations.id),
          eq(conversationMembers.actorId, actorId),
        ),
      )
    const [conversation] = await tx
      .select({ lastSeq: conversations.lastSeq })
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), exists(membership)))
      .for("update")

    if (!conversation) return { status: "missing" } as const

    const [existing] = await tx
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          eq(messages.senderActorId, actorId),
          eq(messages.clientMessageId, input.clientMessageId),
        ),
      )
    if (existing) {
      return existing.text === input.text
        ? ({ status: "ok", row: existing } as const)
        : ({ status: "conflict" } as const)
    }

    const seq = conversation.lastSeq + 1n
    await tx
      .update(conversations)
      .set({ lastSeq: seq })
      .where(eq(conversations.id, conversationId))
    const [row] = await tx
      .insert(messages)
      .values({
        conversationId,
        senderActorId: actorId,
        seq,
        ...input,
      })
      .returning()
    if (!row) throw new Error("Message insert returned no row")

    await tx
      .insert(outboxEvents)
      .values({ type: "message.created", conversationId, messageId: row.id })
    return { status: "ok", row } as const
  })
}

export async function readOutboxBatch(db: Database, limit: number) {
  const rows = await db
    .select({
      event: outboxEvents,
      message: messages,
      memberIds: sql<string[]>`array(select ${conversationMembers.actorId}
      from ${conversationMembers}
      where ${conversationMembers.conversationId} = ${outboxEvents.conversationId})`,
    })
    .from(outboxEvents)
    .leftJoin(messages, eq(messages.id, outboxEvents.messageId))
    .where(isNull(outboxEvents.deliveredAt))
    .orderBy(asc(outboxEvents.occurredAt), asc(outboxEvents.id))
    .limit(limit)

  return rows
}

export async function markEventDelivered(db: Database, id: string) {
  await db
    .update(outboxEvents)
    .set({ deliveredAt: sql`now()` })
    .where(eq(outboxEvents.id, id))
}
