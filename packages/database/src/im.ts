import {
  and,
  asc,
  desc,
  eq,
  gt,
  isNull,
  lt,
  or,
  type SQL,
  sql,
} from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { actorPair } from "./friends"
import { getMembership, lockConversation } from "./groups"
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
const referenced = alias(messages, "referenced")
type Reply = { id: string; text: string } | null

export function conversationRows(db: QueryDb, actorId: string, filter?: SQL) {
  const peerId = sql<string>`case when ${conversations.participantLowId} = ${actorId}
    then ${conversations.participantHighId} else ${conversations.participantLowId} end`
  const unread = alias(messages, "unread_message")

  return db
    .select({
      id: conversations.id,
      type: conversations.type,
      title: conversations.title,
      peerActorId: actors.id,
      peerName: users.name,
      lastActivityAt: conversations.lastActivityAt,
      unreadCount: sql<number>`(select count(*)::int from ${messages} as ${sql.identifier("unread_message")}
      where ${unread.conversationId} = ${conversations.id}
      and ${unread.seq} > ${conversationMembers.lastReadSeq}
      and ${unread.senderActorId} <> ${actorId})`,
    })
    .from(conversationMembers)
    .innerJoin(
      conversations,
      eq(conversationMembers.conversationId, conversations.id),
    )
    .leftJoin(actors, eq(actors.id, peerId))
    .leftJoin(users, eq(actors.userId, users.id))
    .where(
      and(
        eq(conversationMembers.actorId, actorId),
        isNull(conversationMembers.removedAt),
        filter,
      ),
    )
}

export async function listConversationRows(
  db: Database,
  actorId: string,
  limit: number,
  cursor?: {
    id: string
    activity?: Date
  },
  includeGroups = false,
) {
  const activity =
    cursor?.activity ??
    (cursor
      ? (
          await conversationRows(db, actorId, eq(conversations.id, cursor.id))
        )[0]?.lastActivityAt
      : undefined)
  const bound =
    cursor && activity
      ? or(
          lt(conversations.lastActivityAt, activity),
          and(
            eq(conversations.lastActivityAt, activity),
            lt(conversations.id, cursor.id),
          ),
        )
      : undefined
  return conversationRows(
    db,
    actorId,
    and(bound, includeGroups ? undefined : eq(conversations.type, "direct")),
  )
    .orderBy(desc(conversations.lastActivityAt), desc(conversations.id))
    .limit(limit)
}

export async function insertDirect(
  db: Database,
  actorId: string,
  peerId: string,
) {
  const [low, high] = actorPair(actorId, peerId)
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
    const [row] = await conversationRows(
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
  id: string,
  actorId: string,
) {
  return (await getMembership(db, id, actorId)) !== undefined
}

export function listMessageRows(
  db: QueryDb,
  id: string,
  limit: number,
  visibleAfterSeq: bigint,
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
    .select({
      message: messages,
      reply: { id: referenced.id, text: referenced.text },
    })
    .from(messages)
    .leftJoin(
      referenced,
      and(
        eq(referenced.id, messages.replyToMessageId),
        eq(referenced.conversationId, messages.conversationId),
        gt(referenced.seq, visibleAfterSeq),
      ),
    )
    .where(
      and(
        eq(messages.conversationId, id),
        gt(messages.seq, visibleAfterSeq),
        bound,
      ),
    )
    .orderBy(afterSeq !== undefined ? asc(messages.seq) : desc(messages.seq))
    .limit(limit)
}

export async function visibleReply(
  db: QueryDb,
  conversationId: string,
  replyId: string,
  boundary: bigint,
): Promise<Reply> {
  const [row] = await db
    .select({ id: messages.id, text: messages.text })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.id, replyId),
        gt(messages.seq, boundary),
      ),
    )
  return row ?? null
}

export async function readMessage(
  db: QueryDb,
  conversationId: string,
  id: string,
) {
  const [row] = await db
    .select()
    .from(messages)
    .where(
      and(eq(messages.conversationId, conversationId), eq(messages.id, id)),
    )
  return row
}

export async function insertMessage(
  db: Database,
  conversationId: string,
  actorId: string,
  input: {
    clientMessageId: string
    text: string
    format?: "plain" | "markdown"
    replyToMessageId?: string
  },
) {
  return db.transaction(async (tx) => {
    const access = await lockConversation(tx, conversationId, actorId, "update")
    if (!access) return { status: "missing" } as const

    const format = input.format ?? "plain"
    const replyId = input.replyToMessageId ?? null
    const boundary = access.membership.visibleAfterSeq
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
    if (existing && existing.seq <= boundary)
      return { status: "missing" } as const
    if (
      existing &&
      (existing.text !== input.text ||
        existing.format !== format ||
        existing.replyToMessageId !== replyId)
    ) {
      return { status: "conflict" } as const
    }
    const reply = replyId
      ? await visibleReply(tx, conversationId, replyId, boundary)
      : null
    if (existing) return { status: "ok", row: existing, reply } as const
    if (replyId && !reply) return { status: "invalid-reply" } as const

    const seq = access.conversation.lastSeq + 1n
    await tx
      .update(conversations)
      .set({ lastSeq: seq, lastActivityAt: sql`clock_timestamp()` })
      .where(eq(conversations.id, conversationId))
    const [row] = await tx
      .insert(messages)
      .values({
        conversationId,
        senderActorId: actorId,
        seq,
        clientMessageId: input.clientMessageId,
        text: input.text,
        format,
        replyToMessageId: replyId,
      })
      .returning()
    if (!row) throw new Error("Message insert returned no row")
    await tx
      .insert(outboxEvents)
      .values({ type: "message.created", conversationId, messageId: row.id })
    return { status: "ok", row, reply } as const
  })
}

export function readOutboxBatch(db: Database, limit: number) {
  return db
    .select({
      event: outboxEvents,
      message: messages,
      memberIds: sql<string[]>`array(select ${conversationMembers.actorId}
      from ${conversationMembers}
      where ${conversationMembers.conversationId} = ${outboxEvents.conversationId}
      and ${conversationMembers.removedAt} is null)`,
    })
    .from(outboxEvents)
    .leftJoin(messages, eq(messages.id, outboxEvents.messageId))
    .where(isNull(outboxEvents.deliveredAt))
    .orderBy(asc(outboxEvents.occurredAt), asc(outboxEvents.id))
    .limit(limit)
}

export async function markEventDelivered(db: Database, id: string) {
  await db
    .update(outboxEvents)
    .set({ deliveredAt: sql`now()` })
    .where(eq(outboxEvents.id, id))
}

export async function readConversationRow(
  db: QueryDb,
  id: string,
  actorId: string,
) {
  const [row] = await conversationRows(db, actorId, eq(conversations.id, id))
  return row
}
