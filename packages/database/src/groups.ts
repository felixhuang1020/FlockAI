import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm"
import { acceptedFriends } from "./friends"
import type { Database } from "./index"
import {
  actors,
  agentDisplayName,
  agents,
  conversations,
  groupNotices,
  conversationMembers as members,
  messages,
  outboxEvents,
  users,
} from "./schema"

export type ImTransaction = Parameters<
  Parameters<Database["transaction"]>[0]
>[0]
type Reader = Pick<Database, "select">

export function activeMembership(conversationId: string, actorId: string) {
  return and(
    eq(members.conversationId, conversationId),
    eq(members.actorId, actorId),
    isNull(members.removedAt),
  )
}

export async function getMembership(db: Reader, id: string, actorId: string) {
  const [row] = await db
    .select()
    .from(members)
    .where(activeMembership(id, actorId))
  return row
}

export async function lockConversation(
  tx: ImTransaction,
  id: string,
  actorId: string,
  mode: "share" | "update",
) {
  if (!(await getMembership(tx, id, actorId))) return null
  const [conversation] = await tx
    .select()
    .from(conversations)
    .where(eq(conversations.id, id))
    .for(mode)
  if (!conversation) return null
  // A removal may have committed while this transaction waited for the conversation lock.
  const membership = await getMembership(tx, id, actorId)
  return membership ? { conversation, membership } : null
}

export async function listActiveMembers(db: Reader, id: string) {
  return db
    .select({
      actorId: members.actorId,
      name: sql<string>`coalesce(${users.name}, ${agentDisplayName})`,
      image: sql<
        string | null
      >`coalesce('/api/v1/attachments/' || ${agents.avatarAttachmentId}::text || '/download', ${users.image})`,
      role: members.role,
      lastReadSeq: members.lastReadSeq,
      visibleAfterSeq: members.visibleAfterSeq,
      agentId: agents.id,
      agentAvatar: agents.avatar,
      agentColor: agents.color,
      agentEnabled: agents.enabled,
      agentIsPrimary: agents.isPrimary,
    })
    .from(members)
    .innerJoin(actors, eq(actors.id, members.actorId))
    .leftJoin(users, eq(users.id, actors.userId))
    .leftJoin(agents, eq(agents.id, actors.agentId))
    .where(and(eq(members.conversationId, id), isNull(members.removedAt)))
    .orderBy(asc(members.joinedAt), asc(members.actorId))
}

export async function createGroup(
  db: Database,
  actorId: string,
  title: string,
  peerIds: string[],
  agentIds: string[] = [],
  noticeAccepted = false,
) {
  return db.transaction(async (tx) => {
    const peers = [...new Set(peerIds)]
    const agentsList = [...new Set(agentIds)]
    if (
      (agentsList.length > 0 && !noticeAccepted) ||
      peers.some((id) => agentsList.includes(id)) ||
      peers.length + agentsList.length > 63
    )
      return null
    const [creator] = await tx
      .select({ userId: actors.userId })
      .from(actors)
      .where(and(eq(actors.id, actorId), eq(actors.type, "human")))
    if (!creator?.userId) return null
    if (!(await acceptedFriends(tx, actorId, peers))) return null
    if (agentsList.length) {
      const owned = await tx
        .select({ id: agents.id })
        .from(agents)
        .innerJoin(actors, eq(actors.agentId, agents.id))
        .where(
          and(
            inArray(actors.id, agentsList),
            eq(actors.type, "agent"),
            eq(agents.ownerId, creator.userId),
            eq(agents.enabled, true),
          ),
        )
      if (owned.length !== agentsList.length) return null
    }
    const [group] = await tx
      .insert(conversations)
      .values({ type: "group", title })
      .returning()
    if (!group) throw new Error("Group insert returned no row")
    await tx.insert(members).values([
      { conversationId: group.id, actorId, role: "owner" },
      ...peers.map((id) => ({ conversationId: group.id, actorId: id })),
      ...agentsList.map((id) => ({
        conversationId: group.id,
        actorId: id,
        role: "member" as const,
      })),
    ])
    const [creatorRow] = await tx
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, creator.userId))
      .limit(1)
    await insertGroupNotice(tx, {
      conversationId: group.id,
      boundarySeq: group.lastSeq,
      actorId,
      type: "group.created",
      text: `${creatorRow?.name ?? "群主"} 创建了群聊`,
    })
    await tx
      .insert(outboxEvents)
      .values({ conversationId: group.id, type: "conversation.created" })
    return group
  })
}

type Action = "invite" | "remove" | "admin" | "member"
export type MemberChangeResult =
  "ok" | "missing" | "full" | "forbidden" | "notice-required" | "agent-archived"

export async function changeGroupMember(
  db: Database,
  id: string,
  actorId: string,
  targetId: string,
  action: Action,
  options: { noticeAccepted?: boolean } = {},
): Promise<MemberChangeResult> {
  return db.transaction(async (tx) => {
    const access = await lockConversation(tx, id, actorId, "update")
    if (access?.conversation.type !== "group") return "missing"
    const { conversation, membership } = access
    const [actorRow] = await tx
      .select({ userId: actors.userId })
      .from(actors)
      .where(eq(actors.id, actorId))
    const [targetActor] = await tx
      .select({
        type: actors.type,
        ownerId: agents.ownerId,
        enabled: agents.enabled,
      })
      .from(actors)
      .leftJoin(agents, eq(agents.id, actors.agentId))
      .where(eq(actors.id, targetId))
    if (!targetActor) return action === "invite" ? "forbidden" : "missing"
    const isAgent = targetActor.type === "agent"
    const ownAgent = isAgent && targetActor.ownerId === actorRow?.userId
    if (action !== "invite" && action !== "remove" && isAgent)
      return "forbidden"
    if (actorId === targetId) return "forbidden"

    const [target] = await tx
      .select()
      .from(members)
      .where(and(eq(members.conversationId, id), eq(members.actorId, targetId)))
    const changed = {
      conversationId: id,
      type: "member.updated" as const,
      targetActorId: targetId,
    }

    if (action === "invite") {
      if (isAgent) {
        if (!ownAgent) return "forbidden"
        if (!targetActor.enabled) return "agent-archived"
        if (!options.noticeAccepted) return "notice-required"
      } else {
        if (
          membership.role === "member" &&
          (isAgent || conversation.invitePolicy !== "all")
        )
          return "forbidden"
        if (!(await acceptedFriends(tx, actorId, [targetId])))
          return "forbidden"
      }
      if (target && !target.removedAt) return "ok"
      const [total] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(members)
        .where(and(eq(members.conversationId, id), isNull(members.removedAt)))
      if ((total?.count ?? 0) >= 64) return "full"
      const boundary = {
        lastReadSeq: conversation.lastSeq,
        visibleAfterSeq: conversation.lastSeq,
      }
      if (target) {
        await tx
          .update(members)
          .set({
            ...boundary,
            role: "member",
            joinedAt: new Date(),
            removedAt: null,
            membershipVersion: target.membershipVersion + 1,
          })
          .where(
            and(eq(members.conversationId, id), eq(members.actorId, targetId)),
          )
      } else {
        await tx
          .insert(members)
          .values({ conversationId: id, actorId: targetId, ...boundary })
      }
    } else {
      if (!target || target.removedAt)
        return action === "remove" && target ? "ok" : "missing"
      if (target.role === "owner") return "forbidden"
      if (isAgent) {
        if (membership.role === "member" && !ownAgent) return "forbidden"
      } else if (
        membership.role !== "owner" &&
        (action !== "remove" || target.role !== "member")
      ) {
        return "forbidden"
      }
      if (action === target.role) return "ok"
      const patch =
        action === "remove" ? { removedAt: new Date() } : { role: action }
      await tx
        .update(members)
        .set(patch)
        .where(
          and(eq(members.conversationId, id), eq(members.actorId, targetId)),
        )
    }
    const [targetNameRow] = await tx
      .select({
        name: sql<string | null>`coalesce(${users.name}, ${agentDisplayName})`,
      })
      .from(actors)
      .leftJoin(users, eq(actors.userId, users.id))
      .leftJoin(agents, eq(actors.agentId, agents.id))
      .where(eq(actors.id, targetId))
    const targetName = targetNameRow?.name ?? "成员"
    if (action === "invite" || action === "remove") {
      const [actorNameRow] = await tx
        .select({
          name: sql<
            string | null
          >`coalesce(${users.name}, ${agentDisplayName})`,
        })
        .from(actors)
        .leftJoin(users, eq(actors.userId, users.id))
        .leftJoin(agents, eq(actors.agentId, agents.id))
        .where(eq(actors.id, actorId))
      const actorName = actorNameRow?.name ?? "成员"
      await insertGroupNotice(tx, {
        conversationId: id,
        boundarySeq: conversation.lastSeq,
        actorId,
        type: action === "invite" ? "member.invited" : "member.removed",
        text:
          action === "invite"
            ? `${actorName} 邀请 ${targetName} 加入群聊`
            : `${actorName} 将 ${targetName} 移出群聊`,
      })
    }
    await tx.insert(outboxEvents).values(changed)
    return "ok"
  })
}

export async function updateReadCursor(
  db: Database,
  id: string,
  actorId: string,
  seq: bigint,
) {
  return db.transaction(async (tx) => {
    const access = await lockConversation(tx, id, actorId, "update")
    if (!access) return { status: "missing" } as const
    const { membership } = access
    const [target] = await tx
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, id),
          eq(messages.seq, seq),
          gt(messages.seq, membership.visibleAfterSeq),
        ),
      )
    if (!target) return { status: "invalid" } as const
    if (seq <= membership.lastReadSeq) {
      if (membership.markedUnread) {
        await tx
          .update(members)
          .set({ markedUnread: false })
          .where(activeMembership(id, actorId))
      }
      return {
        status: "ok",
        lastReadSeq: membership.lastReadSeq.toString(),
      } as const
    }
    await tx
      .update(members)
      .set({ lastReadSeq: seq, markedUnread: false })
      .where(activeMembership(id, actorId))
    await tx
      .insert(outboxEvents)
      .values({ conversationId: id, type: "receipt.updated" })
    return { status: "ok", lastReadSeq: seq.toString() } as const
  })
}

export async function insertGroupNotice(
  tx: ImTransaction,
  input: {
    conversationId: string
    boundarySeq: bigint
    actorId: string
    type:
      | "group.created"
      | "member.invited"
      | "member.removed"
      | "group.updated"
    text: string
  },
) {
  await tx.insert(groupNotices).values({
    conversationId: input.conversationId,
    boundarySeq: input.boundarySeq,
    actorId: input.actorId,
    type: input.type,
    text: input.text.slice(0, 290),
  })
}
