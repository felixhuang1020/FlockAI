import { and, asc, eq, gt, ne, or, sql } from "drizzle-orm"
import type { Database } from "./index"
import { actors, friendships, users } from "./schema"

export function actorPair(a: string, b: string) {
  return a < b ? ([a, b] as const) : ([b, a] as const)
}

export function searchContacts(
  db: Database,
  actorId: string,
  query: string,
  limit: number,
) {
  const search = query.replace(/[\\%_]/g, "\\$&")
  return db
    .select({ actorId: actors.id, name: users.name })
    .from(actors)
    .innerJoin(users, eq(actors.userId, users.id))
    .where(
      and(
        ne(actors.id, actorId),
        or(
          sql`${actors.id}::text = ${query.toLowerCase()}`,
          sql`${users.name} ilike ${`%${search}%`}`,
        ),
      ),
    )
    .orderBy(asc(users.name), asc(actors.id))
    .limit(limit)
}

export function listFriendRows(
  db: Database,
  actorId: string,
  limit: number,
  afterId?: string,
) {
  const peerId = sql<string>`case when ${friendships.actorLowId} = ${actorId}
    then ${friendships.actorHighId} else ${friendships.actorLowId} end`
  return db
    .select({
      id: friendships.id,
      requestedBy: friendships.requestedBy,
      status: friendships.status,
      peer: { actorId: actors.id, name: users.name },
    })
    .from(friendships)
    .innerJoin(actors, eq(actors.id, peerId))
    .innerJoin(users, eq(actors.userId, users.id))
    .where(
      and(
        or(
          eq(friendships.actorLowId, actorId),
          eq(friendships.actorHighId, actorId),
        ),
        afterId ? gt(friendships.id, afterId) : undefined,
      ),
    )
    .orderBy(asc(friendships.id))
    .limit(limit)
}

export async function requestFriend(
  db: Database,
  actorId: string,
  other: string,
) {
  const [low, high] = actorPair(actorId, other)
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: actors.id })
      .from(actors)
      .where(and(eq(actors.id, other), eq(actors.type, "human")))
    if (!target) return null
    const [fresh] = await tx
      .insert(friendships)
      .values({ actorLowId: low, actorHighId: high, requestedBy: actorId })
      .onConflictDoNothing()
      .returning()
    if (fresh) return fresh
    const [current] = await tx
      .select()
      .from(friendships)
      .where(
        and(eq(friendships.actorLowId, low), eq(friendships.actorHighId, high)),
      )
      .for("update")
    if (current?.status !== "rejected") return current ?? null
    const [reopened] = await tx
      .update(friendships)
      .set({
        status: "pending",
        requestedBy: actorId,
        updatedAt: new Date(),
      })
      .where(eq(friendships.id, current.id))
      .returning()
    return reopened ?? null
  })
}

export async function respondToFriend(
  db: Database,
  id: string,
  actorId: string,
  status: "accepted" | "rejected",
) {
  const recipient = and(
    eq(friendships.id, id),
    ne(friendships.requestedBy, actorId),
    or(
      eq(friendships.actorLowId, actorId),
      eq(friendships.actorHighId, actorId),
    ),
  )
  const [result] = await db
    .update(friendships)
    .set({ status, updatedAt: new Date() })
    .where(and(recipient, eq(friendships.status, "pending")))
    .returning()
  if (result) return result
  const [current] = await db
    .select()
    .from(friendships)
    .where(and(recipient, eq(friendships.status, status)))
  return current ?? null
}

export async function acceptedFriends(
  db: Pick<Database, "select">,
  actorId: string,
  ids: string[],
) {
  if (!ids.length) return true
  const matches = ids.map((id) => {
    const [low, high] = actorPair(actorId, id)
    return and(
      eq(friendships.actorLowId, low),
      eq(friendships.actorHighId, high),
    )
  })
  const rows = await db
    .select({ id: friendships.id })
    .from(friendships)
    .where(and(eq(friendships.status, "accepted"), or(...matches)))
  return rows.length === ids.length
}
