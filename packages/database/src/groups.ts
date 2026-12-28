import { and, asc, eq, gt, isNull, sql } from "drizzle-orm"
import { acceptedFriends } from "./friends"
import type { Database } from "./index"
import {
  actors,
  conversations,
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

export function listActiveMembers(db: Reader, id: string) {
  return db
    .select({
      actorId: members.actorId,
      name: users.name,
      role: members.role,
      lastReadSeq: members.lastReadSeq,
      visibleAfterSeq: members.visibleAfterSeq,
    })
    .from(members)
    .innerJoin(actors, eq(actors.id, members.actorId))
    .innerJoin(users, eq(users.id, actors.userId))
    .where(and(eq(members.conversationId, id), isNull(members.removedAt)))
    .orderBy(asc(members.joinedAt), asc(members.actorId))
}

export async function createGroup(
  db: Database,
  actorId: string,
  title: string,
  peerIds: string[],
) {
  return db.transaction(async (tx) => {
    if (!(await acceptedFriends(tx, actorId, peerIds))) return null
    const [group] = await tx
      .insert(conversations)
      .values({ type: "group", title })
      .returning()
    if (!group) throw new Error("Group insert returned no row")
    await tx
      .insert(members)
      .values([
        { conversationId: group.id, actorId, role: "owner" },
        ...peerIds.map((id) => ({ conversationId: group.id, actorId: id })),
      ])
    await tx
      .insert(outboxEvents)
      .values({ conversationId: group.id, type: "conversation.created" })
    return group
  })
}

type Action = "invite" | "remove" | "admin" | "member"

export async function changeGroupMember(
  db: Database,
  id: string,
  actorId: string,
  targetId: string,
  action: Action,
) {
  return db.transaction(async (tx) => {
    const access = await lockConversation(tx, id, actorId, "update")
    if (access?.conversation.type !== "group") return "missing"
    const { conversation, membership } = access
    if (membership.role === "member" || actorId === targetId) return "forbidden"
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
      if (target && !target.removedAt) return "ok"
      if (!(await acceptedFriends(tx, actorId, [targetId]))) return "forbidden"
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
      if (
        target.role === "owner" ||
        (membership.role !== "owner" &&
          (action !== "remove" || target.role !== "member"))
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
    if (seq <= membership.lastReadSeq)
      return {
        status: "ok",
        lastReadSeq: membership.lastReadSeq.toString(),
      } as const
    await tx
      .update(members)
      .set({ lastReadSeq: seq })
      .where(activeMembership(id, actorId))
    await tx
      .insert(outboxEvents)
      .values({ conversationId: id, type: "receipt.updated" })
    return { status: "ok", lastReadSeq: seq.toString() } as const
  })
}
