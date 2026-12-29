import {
  type GroupSharedItem,
  type GroupSharedQuery,
  attachmentMimeSchema,
} from "@flockai/protocol"
import { extractSafeLinks } from "@flockai/shared"
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm"
import type { Database } from "./index"
import {
  actors,
  agentDisplayName,
  agents,
  attachments,
  conversationMembers,
  messages,
  users,
} from "./schema"

function decodeCursor(cursor?: string) {
  if (!cursor) return undefined
  const [rawSeq, key] = cursor.split("~")
  if (!rawSeq || !key) return undefined
  return { seq: BigInt(rawSeq), id: key }
}

function visibleScope(viewerActorId: string) {
  return and(
    eq(conversationMembers.conversationId, messages.conversationId),
    eq(conversationMembers.actorId, viewerActorId),
    isNull(conversationMembers.removedAt),
    eq(messages.status, "completed"),
    gt(messages.seq, conversationMembers.visibleAfterSeq),
  )
}

/**
 * Shared media & links for a conversation. Always constrained by the viewer's active
 * membership and visibleAfterSeq boundary, non-recalled messages and ready attachments.
 * Links are parsed from text only and never fetched over the network.
 */
export async function listGroupShared(
  db: Database,
  conversationId: string,
  viewerActorId: string,
  query: GroupSharedQuery,
): Promise<{ items: GroupSharedItem[]; nextCursor: string | null }> {
  const limit = query.limit ?? 20
  const cursor = decodeCursor(query.cursor)
  const scope = visibleScope(viewerActorId)

  if (query.kind === "image" || query.kind === "file") {
    const mimeFilter =
      query.kind === "image"
        ? sql`${attachments.mimeType} like 'image/%'`
        : sql`${attachments.mimeType} not like 'image/%' and ${attachments.mimeType} is not null`
    const cursorFilter = cursor
      ? sql`(${messages.seq}, ${attachments.id}) < (${cursor.seq}, ${cursor.id}::uuid)`
      : undefined
    const rows = await db
      .select({
        attachmentId: attachments.id,
        messageId: messages.id,
        seq: messages.seq,
        fileName: attachments.fileName,
        mimeType: attachments.mimeType,
        sizeBytes: sql<number>`coalesce(${attachments.sizeBytes}, ${attachments.declaredSize})`,
        senderActorId: messages.senderActorId,
        senderName: sql<
          string | null
        >`coalesce(${users.name}, ${agentDisplayName})`,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(conversationMembers, scope)
      .innerJoin(
        attachments,
        and(
          eq(attachments.messageId, messages.id),
          eq(attachments.conversationId, messages.conversationId),
          eq(attachments.state, "ready"),
          mimeFilter,
        ),
      )
      .leftJoin(actors, eq(actors.id, messages.senderActorId))
      .leftJoin(users, eq(actors.userId, users.id))
      .leftJoin(agents, eq(actors.agentId, agents.id))
      .where(and(eq(messages.conversationId, conversationId), cursorFilter))
      .orderBy(desc(messages.seq), desc(attachments.id))
      .limit(limit + 1)

    const page = rows.slice(0, limit)
    const items: GroupSharedItem[] = []
    for (const row of page) {
      const mime = attachmentMimeSchema.safeParse(row.mimeType)
      if (!mime.success) continue
      items.push({
        kind: query.kind,
        attachmentId: row.attachmentId,
        messageId: row.messageId,
        seq: row.seq.toString(),
        fileName: row.fileName,
        mimeType: mime.data,
        sizeBytes: row.sizeBytes,
        senderActorId: row.senderActorId,
        senderName: row.senderName,
        createdAt: row.createdAt.toISOString(),
      })
    }
    const last = page.at(-1)
    return {
      items,
      nextCursor:
        rows.length > limit && last
          ? `${last.seq.toString()}~${last.attachmentId}`
          : null,
    }
  }

  // Link pages are bounded per source-message batch so multiple links in one message
  // never get split or duplicated across pages.
  const cursorFilter = cursor
    ? sql`(${messages.seq}, ${messages.id}) < (${cursor.seq}, ${cursor.id}::uuid)`
    : undefined
  const rows = await db
    .select({
      messageId: messages.id,
      seq: messages.seq,
      text: messages.text,
      senderActorId: messages.senderActorId,
      senderName: sql<
        string | null
      >`coalesce(${users.name}, ${agentDisplayName})`,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .innerJoin(conversationMembers, scope)
    .leftJoin(actors, eq(actors.id, messages.senderActorId))
    .leftJoin(users, eq(actors.userId, users.id))
    .leftJoin(agents, eq(actors.agentId, agents.id))
    .where(
      and(
        eq(messages.conversationId, conversationId),
        sql`${messages.text} ~* 'https?://'`,
        cursorFilter,
      ),
    )
    .orderBy(desc(messages.seq), desc(messages.id))
    .limit(limit + 1)

  const page = rows.slice(0, limit)
  const last = page.at(-1)
  const items: GroupSharedItem[] = []
  for (const message of page) {
    for (const link of extractSafeLinks(message.text, 5)) {
      items.push({
        kind: "link",
        url: link.url,
        host: link.host,
        excerpt: message.text.trim().slice(0, 160),
        messageId: message.messageId,
        seq: message.seq.toString(),
        senderActorId: message.senderActorId,
        senderName: message.senderName,
        createdAt: message.createdAt.toISOString(),
      })
    }
  }
  return {
    items,
    nextCursor:
      rows.length > limit && last
        ? `${last.seq.toString()}~${last.messageId}`
        : null,
  }
}
