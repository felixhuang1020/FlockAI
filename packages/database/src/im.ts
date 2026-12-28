import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  type SQL,
  sql,
} from "drizzle-orm"
import type { ToolRegistry } from "@flockai/tools"
import { alias } from "drizzle-orm/pg-core"
import { enqueueAgentRun } from "./agent-runs"
import { actorPair } from "./friends"
import { getMembership, lockConversation } from "./groups"
import type { Database } from "./index"
import { appendMessage } from "./message-write"
import {
  actors,
  agentDisplayName,
  agentRuns,
  agents,
  conversationMembers,
  conversations,
  messageMentions,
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
      peerName: sql<
        string | null
      >`coalesce(${users.name}, ${agentDisplayName})`,
      agentId: agents.id,
      agentAvatar: agents.avatar,
      agentEnabled: agents.enabled,
      agentCount: sql<number>`(select count(*)::int from "flockai"."conversation_members" cm join "flockai"."actors" ac on ac.id = cm.actor_id where cm.conversation_id = ${conversations.id} and cm.removed_at is null and ac.type = 'agent')`,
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
    .leftJoin(agents, eq(actors.agentId, agents.id))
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
      .leftJoin(agents, eq(actors.agentId, agents.id))
      .where(
        and(
          eq(actors.id, peerId),
          or(
            eq(actors.type, "human"),
            and(
              eq(agents.enabled, true),
              eq(
                agents.ownerId,
                sql`(select ${actors.userId} from ${actors} where ${actors.id} = ${actorId})`,
              ),
            ),
          ),
        ),
      )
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

export async function mentionIdsByMessage(
  db: QueryDb,
  messageIds: readonly string[],
) {
  const result = new Map<string, string[]>()
  if (!messageIds.length) return result
  const rows = await db
    .select({
      messageId: messageMentions.messageId,
      actorId: messageMentions.actorId,
    })
    .from(messageMentions)
    .where(inArray(messageMentions.messageId, [...messageIds]))
    .orderBy(asc(messageMentions.actorId))
  for (const row of rows) {
    const list = result.get(row.messageId) ?? []
    list.push(row.actorId)
    result.set(row.messageId, list)
  }
  return result
}

export async function chatRunTriggerVisible(
  db: QueryDb,
  runId: string,
  conversationId: string,
  boundary: bigint,
) {
  const [row] = await db
    .select({ id: agentRuns.id })
    .from(agentRuns)
    .innerJoin(
      messages,
      and(
        eq(messages.id, agentRuns.triggerMessageId),
        eq(messages.conversationId, agentRuns.conversationId),
      ),
    )
    .where(
      and(
        eq(agentRuns.id, runId),
        eq(agentRuns.conversationId, conversationId),
        isNotNull(agentRuns.replyActorId),
        gt(messages.seq, boundary),
      ),
    )
    .limit(1)
  return !!row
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
    mentionActorIds?: string[]
    confirmedTools?: string[]
  },
  toolRegistry?: ToolRegistry,
) {
  return db.transaction(async (tx) => {
    const access = await lockConversation(tx, conversationId, actorId, "update")
    if (!access) return { status: "missing" } as const

    const format = input.format ?? "plain"
    const replyId = input.replyToMessageId ?? null
    const mentions = [...new Set(input.mentionActorIds ?? [])].sort()
    const boundary = access.membership.visibleAfterSeq
    if (mentions.length) {
      const activeMentions = await tx
        .select({ actorId: conversationMembers.actorId })
        .from(conversationMembers)
        .where(
          and(
            eq(conversationMembers.conversationId, conversationId),
            inArray(conversationMembers.actorId, mentions),
            isNull(conversationMembers.removedAt),
          ),
        )
      if (activeMentions.length !== mentions.length)
        return { status: "invalid-mention" } as const
    }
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
    if (existing) {
      const existingMentions = [
        ...((await mentionIdsByMessage(tx, [existing.id])).get(existing.id) ??
          []),
      ].sort()
      if (
        existing.text !== input.text ||
        existing.format !== format ||
        existing.replyToMessageId !== replyId ||
        existingMentions.join(",") !== mentions.join(",")
      ) {
        return { status: "conflict" } as const
      }
    }
    const reply = replyId
      ? await visibleReply(tx, conversationId, replyId, boundary)
      : null
    if (existing) return { status: "ok", row: existing, reply } as const
    if (replyId && !reply) return { status: "invalid-reply" } as const

    const targets: { id: string; actorId: string }[] = []
    if (access.conversation.type === "direct") {
      const [agent] = await tx
        .select({
          id: agents.id,
          enabled: agents.enabled,
          actorId: actors.id,
        })
        .from(actors)
        .innerJoin(agents, eq(agents.id, actors.agentId))
        .where(
          sql`${actors.id} in (${access.conversation.participantLowId}, ${access.conversation.participantHighId})`,
        )
        .for("share")
      if (agent && !agent.enabled) return { status: "agent-archived" } as const
      if (agent) targets.push(agent)
    } else if (mentions.length) {
      // Only structured mentions of enabled Agent members in a group trigger runs.
      const mentionedAgents = await tx
        .select({
          id: agents.id,
          enabled: agents.enabled,
          actorId: actors.id,
        })
        .from(actors)
        .innerJoin(agents, eq(agents.id, actors.agentId))
        .where(and(inArray(actors.id, mentions), eq(actors.type, "agent")))
        .orderBy(asc(actors.id))
        .for("share")
      if (mentionedAgents.some((agent) => !agent.enabled))
        return { status: "agent-archived" } as const
      targets.push(...mentionedAgents)
    }

    const row = await appendMessage(tx, access.conversation, {
      senderActorId: actorId,
      clientMessageId: input.clientMessageId,
      text: input.text,
      format,
      replyToMessageId: replyId,
    })
    if (mentions.length)
      await tx.insert(messageMentions).values(
        mentions.map((mentionedActorId) => ({
          conversationId,
          messageId: row.id,
          actorId: mentionedActorId,
        })),
      )
    for (const target of targets) {
      if (
        !(await enqueueAgentRun(
          tx,
          {
            agentId: target.id,
            actorId,
            conversationId,
            triggerMessageId: row.id,
          },
          1,
          {
            replyActorId: target.actorId,
            confirmedTools: input.confirmedTools,
            toolRegistry,
          },
        ))
      )
        throw new Error("Authorized Agent run was not created")
    }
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
