import type { ReactionSummary } from "@flockai/protocol"
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  sql,
} from "drizzle-orm"
import { insertGroupNotice, lockConversation } from "./groups"
import type { Database } from "./index"
import {
  actors,
  agentDisplayName,
  agents,
  attachments,
  conversationMembers,
  conversations,
  groupNotices,
  messageMentions,
  messageReactions,
  messages,
  outboxEvents,
  users,
} from "./schema"

type Reader = Pick<Database, "select">

export async function actorDisplayName(tx: Reader, actorId: string) {
  const [row] = await tx
    .select({
      name: sql<string | null>`coalesce(${users.name}, ${agentDisplayName})`,
    })
    .from(actors)
    .leftJoin(users, eq(actors.userId, users.id))
    .leftJoin(agents, eq(actors.agentId, agents.id))
    .where(eq(actors.id, actorId))
    .limit(1)
  return row?.name ?? "成员"
}

export async function updateConversationPreferences(
  db: Database,
  conversationId: string,
  actorId: string,
  input: {
    pinned?: boolean
    muted?: boolean
    archived?: boolean
    markedUnread?: boolean
  },
) {
  return db.transaction(async (tx) => {
    const access = await lockConversation(tx, conversationId, actorId, "update")
    if (!access) return null
    const { membership } = access
    const patch: Partial<typeof conversationMembers.$inferInsert> = {}
    if (input.pinned !== undefined)
      patch.pinnedAt = input.pinned ? (membership.pinnedAt ?? new Date()) : null
    if (input.muted !== undefined) patch.isMuted = input.muted
    if (input.archived !== undefined)
      patch.archivedAt = input.archived
        ? (membership.archivedAt ?? new Date())
        : null
    if (input.markedUnread !== undefined)
      patch.markedUnread = input.markedUnread
    const [row] = await tx
      .update(conversationMembers)
      .set(patch)
      .where(
        and(
          eq(conversationMembers.conversationId, conversationId),
          eq(conversationMembers.actorId, actorId),
          isNull(conversationMembers.removedAt),
        ),
      )
      .returning()
    return row ?? null
  })
}

export async function recallMessage(
  db: Database,
  conversationId: string,
  messageId: string,
  actorId: string,
  windowHours: number,
) {
  return db.transaction(async (tx) => {
    const access = await lockConversation(tx, conversationId, actorId, "update")
    if (!access) return { status: "missing" } as const
    const [target] = await tx
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          eq(messages.id, messageId),
          gt(messages.seq, access.membership.visibleAfterSeq),
        ),
      )
      .for("update")
    if (!target) return { status: "missing" } as const
    if (target.status === "recalled")
      return { status: "ok" as const, row: target }
    const isSender = target.senderActorId === actorId
    const canModerate =
      access.conversation.type === "group" &&
      (access.membership.role === "owner" || access.membership.role === "admin")
    if (!isSender && !canModerate) return { status: "forbidden" } as const
    const ageMs = Date.now() - target.createdAt.getTime()
    if (isSender && ageMs > windowHours * 3_600_000)
      return { status: "expired" } as const

    await tx
      .delete(messageMentions)
      .where(eq(messageMentions.messageId, messageId))
    await tx
      .delete(messageReactions)
      .where(eq(messageReactions.messageId, messageId))
    const [updated] = await tx
      .update(messages)
      .set({ status: "recalled", recalledAt: sql`now()`, text: "" })
      .where(eq(messages.id, messageId))
      .returning()
    if (!updated) throw new Error("Recall update returned no row")
    await tx.insert(outboxEvents).values({
      type: "message.updated",
      conversationId,
      messageId,
    })
    return { status: "ok" as const, row: updated }
  })
}

export async function setMessageReaction(
  db: Database,
  conversationId: string,
  messageId: string,
  actorId: string,
  emoji: string,
  active: boolean,
) {
  return db.transaction(async (tx) => {
    const access = await lockConversation(tx, conversationId, actorId, "share")
    if (!access) return { status: "missing" } as const
    const [target] = await tx
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          eq(messages.id, messageId),
          eq(messages.status, "completed"),
          gt(messages.seq, access.membership.visibleAfterSeq),
        ),
      )
      .limit(1)
    if (!target) return { status: "missing" } as const
    if (active) {
      await tx
        .insert(messageReactions)
        .values({ conversationId, messageId, actorId, emoji })
        .onConflictDoNothing()
    } else {
      await tx
        .delete(messageReactions)
        .where(
          and(
            eq(messageReactions.messageId, messageId),
            eq(messageReactions.actorId, actorId),
            eq(messageReactions.emoji, emoji),
          ),
        )
    }
    await tx.insert(outboxEvents).values({
      type: "reaction.updated",
      conversationId,
      messageId,
    })
    return { status: "ok" as const }
  })
}

export async function reactionSummariesByMessage(
  db: Reader,
  messageIds: readonly string[],
  viewerActorId: string,
) {
  const result = new Map<string, ReactionSummary[]>()
  if (!messageIds.length) return result
  const rows = await db
    .select({
      messageId: messageReactions.messageId,
      emoji: messageReactions.emoji,
      count: sql<number>`count(*)::int`,
      mine: sql<number>`count(*) filter (where ${messageReactions.actorId} = ${viewerActorId})::int`,
    })
    .from(messageReactions)
    .where(inArray(messageReactions.messageId, [...messageIds]))
    .groupBy(messageReactions.messageId, messageReactions.emoji)
  for (const row of rows) {
    const list = result.get(row.messageId) ?? []
    list.push({
      emoji: row.emoji,
      count: row.count,
      reactedByMe: row.mine > 0,
    })
    result.set(row.messageId, list)
  }
  for (const [key, list] of result) {
    list.sort((a, b) => b.count - a.count || a.emoji.localeCompare(b.emoji))
    result.set(key, list)
  }
  return result
}

export type GroupNoticeRow = typeof groupNotices.$inferSelect

export async function listGroupNotices(
  db: Reader,
  conversationId: string,
  visibleAfterSeq: bigint,
  range?: { minSeq: bigint; maxSeq: bigint },
) {
  const bounds = range
    ? and(
        gte(groupNotices.boundarySeq, visibleAfterSeq),
        gte(groupNotices.boundarySeq, range.minSeq - 1n),
        sql`${groupNotices.boundarySeq} <= ${range.maxSeq}`,
      )
    : gte(groupNotices.boundarySeq, visibleAfterSeq)
  return db
    .select()
    .from(groupNotices)
    .where(and(eq(groupNotices.conversationId, conversationId), bounds))
    .orderBy(
      asc(groupNotices.boundarySeq),
      asc(groupNotices.createdAt),
      asc(groupNotices.id),
    )
    .limit(50)
}

export async function updateGroupDetails(
  db: Database,
  conversationId: string,
  actorId: string,
  input: {
    title?: string
    announcement?: string | null
    avatarAttachmentId?: string | null
    invitePolicy?: "admins" | "all"
    editInfoPolicy?: "admins" | "all"
  },
) {
  return db.transaction(async (tx) => {
    const access = await lockConversation(tx, conversationId, actorId, "update")
    if (access?.conversation.type !== "group")
      return { status: "missing" } as const
    const [actorRow] = await tx
      .select({ type: actors.type })
      .from(actors)
      .where(eq(actors.id, actorId))
    if (actorRow?.type !== "human") return { status: "forbidden" } as const

    const isAdmin =
      access.membership.role === "owner" || access.membership.role === "admin"
    const changingPermissions =
      input.invitePolicy !== undefined || input.editInfoPolicy !== undefined
    const changingInfo =
      input.title !== undefined ||
      input.announcement !== undefined ||
      input.avatarAttachmentId !== undefined
    if (changingPermissions && !isAdmin) return { status: "forbidden" } as const
    if (
      changingInfo &&
      !isAdmin &&
      access.conversation.editInfoPolicy !== "all"
    )
      return { status: "forbidden" } as const

    if (input.avatarAttachmentId) {
      const [avatar] = await tx
        .select({
          uploaderActorId: attachments.uploaderActorId,
          state: attachments.state,
          purpose: attachments.purpose,
          mimeType: attachments.mimeType,
        })
        .from(attachments)
        .where(eq(attachments.id, input.avatarAttachmentId))
      if (
        !avatar ||
        avatar.uploaderActorId !== actorId ||
        avatar.state !== "ready" ||
        avatar.purpose !== "avatar" ||
        !avatar.mimeType?.startsWith("image/")
      )
        return { status: "invalid-avatar" } as const
    }

    const nextTitle = input.title ?? access.conversation.title
    const nextAnnouncement =
      input.announcement === undefined
        ? access.conversation.announcement
        : input.announcement?.trim() || null
    const nextAvatar =
      input.avatarAttachmentId === undefined
        ? access.conversation.avatarAttachmentId
        : input.avatarAttachmentId
    const nextInvitePolicy =
      input.invitePolicy ?? access.conversation.invitePolicy
    const nextEditInfoPolicy =
      input.editInfoPolicy ?? access.conversation.editInfoPolicy

    const titleChanged = nextTitle !== access.conversation.title
    const noticeChanged = nextAnnouncement !== access.conversation.announcement
    const avatarChanged = nextAvatar !== access.conversation.avatarAttachmentId
    const policyChanged =
      nextInvitePolicy !== access.conversation.invitePolicy ||
      nextEditInfoPolicy !== access.conversation.editInfoPolicy

    const [updated] = await tx
      .update(conversations)
      .set({
        title: nextTitle,
        announcement: nextAnnouncement,
        avatarAttachmentId: nextAvatar,
        invitePolicy: nextInvitePolicy,
        editInfoPolicy: nextEditInfoPolicy,
      })
      .where(eq(conversations.id, conversationId))
      .returning()

    if (titleChanged || noticeChanged || avatarChanged || policyChanged) {
      const actorName = await actorDisplayName(tx, actorId)
      const text = titleChanged
        ? `${actorName} 将群名称修改为「${nextTitle}」`
        : noticeChanged
          ? `${actorName} 更新了群公告`
          : avatarChanged
            ? nextAvatar
              ? `${actorName} 更新了群头像`
              : `${actorName} 恢复了默认群头像`
            : `${actorName} 更新了群权限设置`
      await insertGroupNotice(tx, {
        conversationId,
        boundarySeq: access.conversation.lastSeq,
        actorId,
        type: "group.updated",
        text,
      })
      await tx.insert(outboxEvents).values({
        type: "conversation.updated",
        conversationId,
      })
    }
    return {
      status: "ok" as const,
      titleChanged,
      noticeChanged,
      row: updated,
    }
  })
}

export function escapeLikePattern(raw: string) {
  return `%${raw.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`
}

export async function searchMessages(
  db: Database,
  viewerActorId: string,
  query: string,
  limit: number,
  options: { conversationId?: string; beforeSeq?: string } = {},
) {
  const pattern = escapeLikePattern(query)
  const rows = await db
    .select({
      id: messages.id,
      conversationId: messages.conversationId,
      seq: messages.seq,
      text: messages.text,
      createdAt: messages.createdAt,
      senderActorId: messages.senderActorId,
      senderName: sql<
        string | null
      >`coalesce(${users.name}, ${agentDisplayName})`,
    })
    .from(messages)
    .innerJoin(
      conversationMembers,
      and(
        eq(conversationMembers.conversationId, messages.conversationId),
        eq(conversationMembers.actorId, viewerActorId),
        isNull(conversationMembers.removedAt),
      ),
    )
    .leftJoin(actors, eq(actors.id, messages.senderActorId))
    .leftJoin(users, eq(actors.userId, users.id))
    .leftJoin(agents, eq(actors.agentId, agents.id))
    .where(
      and(
        options.conversationId
          ? eq(messages.conversationId, options.conversationId)
          : undefined,
        eq(messages.status, "completed"),
        gt(messages.seq, conversationMembers.visibleAfterSeq),
        options.beforeSeq
          ? lt(messages.seq, BigInt(options.beforeSeq))
          : undefined,
        sql`${messages.text} ilike ${pattern} escape '\\'`,
      ),
    )
    .orderBy(desc(messages.seq), desc(messages.id))
    .limit(limit + 1)
  return { items: rows.slice(0, limit), hasMore: rows.length > limit }
}

export async function updateUserAvatarImage(
  db: Database,
  userId: string,
  imageUrl: string,
) {
  await db
    .update(users)
    .set({ image: imageUrl, updatedAt: sql`now()` })
    .where(eq(users.id, userId))
}
