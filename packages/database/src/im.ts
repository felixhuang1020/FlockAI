import type { ToolRegistry } from "@flockai/tools"
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { enqueueAgentRun } from "./agent-runs"
import {
  attachmentsForMessage,
  bindAttachmentToMessage,
  lockAttachableRows,
} from "./attachments"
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
type Reply = { id: string; text: string; seq: bigint } | null

export function conversationRows(db: QueryDb, actorId: string, filter?: SQL) {
  const peerId = sql<string>`case when ${conversations.participantLowId} = ${actorId}
    then ${conversations.participantHighId} else ${conversations.participantLowId} end`
  const unread = alias(messages, "unread_message")

  return db
    .select({
      id: conversations.id,
      type: conversations.type,
      title: conversations.title,
      announcement: conversations.announcement,
      avatarAttachmentId: conversations.avatarAttachmentId,
      invitePolicy: conversations.invitePolicy,
      editInfoPolicy: conversations.editInfoPolicy,
      memberPreviewNames: sql<unknown>`(select coalesce(json_agg(t.name), '[]'::json) from (select coalesce(u.name, case when jsonb_typeof(ag.configuration) = 'string' then (ag.configuration #>> '{}')::jsonb else ag.configuration end ->> 'name') as name from "flockai"."conversation_members" gcm join "flockai"."actors" ga on ga.id = gcm.actor_id left join "flockai"."users" u on u.id = ga.user_id left join "flockai"."agents" ag on ag.id = ga.agent_id where gcm.conversation_id = ${conversations.id} and gcm.removed_at is null order by gcm.joined_at asc, gcm.actor_id asc limit 4) t)`,
      pinnedAt: conversationMembers.pinnedAt,
      isMuted: conversationMembers.isMuted,
      archivedAt: conversationMembers.archivedAt,
      markedUnread: conversationMembers.markedUnread,
      unreadMention: sql<boolean>`exists (select 1 from ${messageMentions} mm join ${messages} mention_msg on mention_msg.id = mm.message_id where mention_msg.conversation_id = ${conversations.id} and mm.actor_id = ${actorId} and mention_msg.seq > ${conversationMembers.lastReadSeq} and mention_msg.seq > ${conversationMembers.visibleAfterSeq} and mention_msg.status = 'completed')`,
      peerActorId: actors.id,
      peerImage: sql<
        string | null
      >`coalesce('/api/v1/attachments/' || ${agents.avatarAttachmentId}::text || '/download', ${users.image})`,
      peerName: sql<
        string | null
      >`coalesce(${users.name}, ${agentDisplayName})`,
      agentId: agents.id,
      agentAvatar: agents.avatar,
      agentColor: agents.color,
      agentEnabled: agents.enabled,
      peerIsPrimary: agents.isPrimary,
      agentQuickPrompts: sql<unknown>`(case when jsonb_typeof(${agents.configuration}) = 'string' then (${agents.configuration} #>> '{}')::jsonb else ${agents.configuration} end)->'quickPrompts'`,
      agentCount: sql<number>`(select count(*)::int from "flockai"."conversation_members" cm join "flockai"."actors" ac on ac.id = cm.actor_id where cm.conversation_id = ${conversations.id} and cm.removed_at is null and ac.type = 'agent')`,
      lastActivityAt: conversations.lastActivityAt,
      unreadCount: sql<number>`(select count(*)::int from ${messages} as ${sql.identifier("unread_message")}
      where ${unread.conversationId} = ${conversations.id}
      and ${unread.seq} > ${conversationMembers.lastReadSeq}
      and ${unread.senderActorId} <> ${actorId}
      and ${unread.status} = 'completed')`,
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
  options: { archivedOnly?: boolean; offset?: number } = {},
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
  const archivedFilter = options.archivedOnly
    ? isNotNull(conversationMembers.archivedAt)
    : isNull(conversationMembers.archivedAt)
  const query = conversationRows(
    db,
    actorId,
    and(
      bound,
      includeGroups ? undefined : eq(conversations.type, "direct"),
      archivedFilter,
    ),
  )
    .orderBy(
      sql`${conversationMembers.pinnedAt} is null`,
      desc(conversationMembers.pinnedAt),
      desc(conversations.lastActivityAt),
      desc(conversations.id),
    )
    .limit(limit)
  return options.offset !== undefined ? query.offset(options.offset) : query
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
    aroundSeq?: string
  },
) {
  const { beforeSeq, afterSeq, aroundSeq } = cursor
  let bound: SQL | undefined
  if (afterSeq !== undefined) bound = gt(messages.seq, BigInt(afterSeq))
  else if (beforeSeq !== undefined) bound = lt(messages.seq, BigInt(beforeSeq))
  else if (aroundSeq !== undefined) {
    const half = BigInt(Math.max(1, Math.floor(limit / 2)))
    const target = BigInt(aroundSeq)
    bound = and(
      gte(messages.seq, target - half),
      lte(messages.seq, target + half),
    )
  }
  return db
    .select({
      message: messages,
      reply: { id: referenced.id, text: referenced.text, seq: referenced.seq },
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
    .orderBy(
      afterSeq !== undefined || aroundSeq !== undefined
        ? asc(messages.seq)
        : desc(messages.seq),
    )
    .limit(limit)
}

export async function visibleReply(
  db: QueryDb,
  conversationId: string,
  replyId: string,
  boundary: bigint,
): Promise<Reply> {
  const [row] = await db
    .select({ id: messages.id, text: messages.text, seq: messages.seq })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.id, replyId),
        eq(messages.status, "completed"),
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
    attachmentIds?: string[]
    forwarded?: boolean
    runMode?: "quick" | "smart"
  },
  options: { toolRegistry?: ToolRegistry } = {},
) {
  return db.transaction(async (tx) => {
    const access = await lockConversation(tx, conversationId, actorId, "update")
    if (!access) return { status: "missing" } as const

    const format = input.format ?? "plain"
    const forwarded = input.forwarded ?? false
    const replyId = input.replyToMessageId ?? null
    const mentions = [...new Set(input.mentionActorIds ?? [])].sort()
    const attachmentIds = input.attachmentIds ?? []
    if (new Set(attachmentIds).size !== attachmentIds.length)
      return { status: "invalid-attachment" } as const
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
    const candidateAttachments = await lockAttachableRows(tx, attachmentIds)
    if (candidateAttachments.length !== attachmentIds.length)
      return { status: "invalid-attachment" } as const
    const candidateById = new Map(
      candidateAttachments.map((row) => [row.id, row]),
    )
    for (const attachmentId of attachmentIds) {
      const item = candidateById.get(attachmentId)
      if (
        !item ||
        item.uploaderActorId !== actorId ||
        item.state !== "ready" ||
        (item.messageId !== null && item.messageId !== existing?.id)
      )
        return { status: "invalid-attachment" } as const
    }
    if (existing) {
      const attached = await attachmentsForMessage(tx, existing.id)
      const attachedIds = attached.map((item) => item.id)
      const existingMentions = [
        ...((await mentionIdsByMessage(tx, [existing.id])).get(existing.id) ??
          []),
      ].sort()
      if (
        existing.text !== input.text ||
        existing.format !== format ||
        existing.replyToMessageId !== replyId ||
        existing.forwarded !== forwarded ||
        existingMentions.join(",") !== mentions.join(",") ||
        attachedIds.join(",") !== attachmentIds.join(",")
      ) {
        return { status: "conflict" } as const
      }
    }
    const reply = replyId
      ? await visibleReply(tx, conversationId, replyId, boundary)
      : null
    if (existing)
      return { status: "ok", row: existing, reply, attachmentIds } as const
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
      forwarded,
    })
    if (mentions.length)
      await tx.insert(messageMentions).values(
        mentions.map((mentionedActorId) => ({
          conversationId,
          messageId: row.id,
          actorId: mentionedActorId,
        })),
      )
    for (let index = 0; index < attachmentIds.length; index++) {
      const attachmentId = attachmentIds[index]
      if (attachmentId)
        await bindAttachmentToMessage(
          tx,
          attachmentId,
          conversationId,
          row.id,
          index,
        )
    }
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
            toolRegistry: options.toolRegistry,
            runMode: input.runMode,
          },
        ))
      )
        throw new Error("Authorized Agent run was not created")
    }
    return { status: "ok", row, reply, attachmentIds } as const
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

export async function lastVisibleMessageRows(
  db: QueryDb,
  actorId: string,
  conversationIds: readonly string[],
) {
  if (!conversationIds.length) return []
  const ranked = db
    .select({
      id: messages.id,
      conversationId: messages.conversationId,
      seq: messages.seq,
      text: messages.text,
      status: messages.status,
      format: messages.format,
      createdAt: messages.createdAt,
      senderActorId: messages.senderActorId,
      senderName: sql<
        string | null
      >`coalesce(${users.name}, ${agentDisplayName})`.as("senderName"),
      rank: sql<number>`row_number() over (partition by ${messages.conversationId} order by ${messages.seq} desc)`.as(
        "rank",
      ),
    })
    .from(messages)
    .innerJoin(
      conversationMembers,
      and(
        eq(conversationMembers.conversationId, messages.conversationId),
        eq(conversationMembers.actorId, actorId),
        isNull(conversationMembers.removedAt),
        gt(messages.seq, conversationMembers.visibleAfterSeq),
      ),
    )
    .leftJoin(actors, eq(actors.id, messages.senderActorId))
    .leftJoin(users, eq(actors.userId, users.id))
    .leftJoin(agents, eq(actors.agentId, agents.id))
    .where(inArray(messages.conversationId, [...conversationIds]))
    .as("ranked_last_messages")
  return db
    .select({
      id: ranked.id,
      conversationId: ranked.conversationId,
      seq: ranked.seq,
      text: ranked.text,
      status: ranked.status,
      format: ranked.format,
      createdAt: ranked.createdAt,
      senderActorId: ranked.senderActorId,
      senderName: ranked.senderName,
    })
    .from(ranked)
    .where(eq(ranked.rank, 1))
}

export async function findVisibleSourceMessages(
  db: QueryDb,
  actorId: string,
  messageIds: readonly string[],
) {
  if (!messageIds.length) return []
  return db
    .select({ message: messages })
    .from(messages)
    .innerJoin(
      conversationMembers,
      and(
        eq(conversationMembers.conversationId, messages.conversationId),
        eq(conversationMembers.actorId, actorId),
        isNull(conversationMembers.removedAt),
        gt(messages.seq, conversationMembers.visibleAfterSeq),
      ),
    )
    .where(
      and(
        inArray(messages.id, [...messageIds]),
        eq(messages.status, "completed"),
      ),
    )
}

export async function readConversationRowsByIds(
  db: QueryDb,
  actorId: string,
  ids: readonly string[],
) {
  if (!ids.length) return []
  return conversationRows(db, actorId, inArray(conversations.id, [...ids]))
}
