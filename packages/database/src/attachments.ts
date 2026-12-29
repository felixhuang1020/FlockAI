import { and, asc, eq, inArray, isNull, lt, sql } from "drizzle-orm"
import { lockConversation } from "./groups"
import type { Database } from "./index"
import { agents, attachments, conversations, messages, users } from "./schema"

export type AttachmentRow = typeof attachments.$inferSelect
type QueryDb = Pick<Database, "select">
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0]

export async function insertAttachmentRecord(
  db: Database,
  input: {
    uploaderActorId: string
    objectKey: string
    fileName: string
    declaredMime: string
    declaredSize: number
    purpose?: "chat" | "avatar"
  },
) {
  const [row] = await db.insert(attachments).values(input).returning()
  if (!row) throw new Error("Attachment insert returned no row")
  return row
}

export async function getAttachmentRecord(db: QueryDb, id: string) {
  const [row] = await db
    .select()
    .from(attachments)
    .where(eq(attachments.id, id))
    .limit(1)
  return row
}

export async function completeAttachmentRecord(
  db: Database,
  id: string,
  uploaderActorId: string,
  verified: { sizeBytes: number; mimeType: string },
) {
  return (
    (
      await db
        .update(attachments)
        .set({
          state: "ready",
          sizeBytes: verified.sizeBytes,
          mimeType: verified.mimeType,
          completedAt: sql`now()`,
        })
        .where(
          and(
            eq(attachments.id, id),
            eq(attachments.uploaderActorId, uploaderActorId),
            eq(attachments.state, "pending"),
          ),
        )
        .returning()
    )[0] ?? null
  )
}

export async function rejectAttachmentRecord(
  db: Database,
  id: string,
  uploaderActorId: string,
) {
  await db
    .update(attachments)
    .set({ state: "rejected" })
    .where(
      and(
        eq(attachments.id, id),
        eq(attachments.uploaderActorId, uploaderActorId),
        eq(attachments.state, "pending"),
      ),
    )
}

export async function attachmentRowsForMessages(
  db: QueryDb,
  messageIds: readonly string[],
) {
  const map = new Map<string, AttachmentRow[]>()
  if (!messageIds.length) return map
  const rows = await db
    .select()
    .from(attachments)
    .where(
      and(
        inArray(attachments.messageId, [...messageIds]),
        eq(attachments.state, "ready"),
      ),
    )
    .orderBy(asc(attachments.messageId), asc(attachments.position))
  for (const row of rows) {
    if (!row.messageId) continue
    const list = map.get(row.messageId) ?? []
    list.push(row)
    map.set(row.messageId, list)
  }
  return map
}

export async function lockAttachableRows(
  tx: Tx,
  ids: readonly string[],
): Promise<AttachmentRow[]> {
  if (!ids.length) return []
  return tx
    .select()
    .from(attachments)
    .where(inArray(attachments.id, [...ids]))
    .for("update")
}

export async function bindAttachmentToMessage(
  tx: Tx,
  id: string,
  conversationId: string,
  messageId: string,
  position: number,
) {
  await tx
    .update(attachments)
    .set({ conversationId, messageId, position })
    .where(eq(attachments.id, id))
}

export async function attachmentsForMessage(
  tx: Tx,
  messageId: string,
): Promise<AttachmentRow[]> {
  return tx
    .select()
    .from(attachments)
    .where(
      and(eq(attachments.messageId, messageId), eq(attachments.state, "ready")),
    )
    .orderBy(asc(attachments.position))
}

function unboundAvatar() {
  return sql`not exists (select 1 from ${agents} where ${agents.avatarAttachmentId} = ${attachments.id})
    and not exists (select 1 from ${conversations} where ${conversations.avatarAttachmentId} = ${attachments.id})
    and not exists (select 1 from ${users} where ${users.image} = '/api/v1/attachments/' || ${attachments.id}::text || '/download')`
}

// Serialize the object deletion with Agent avatar binding.
export async function deleteOrphanAvatar(
  db: Database,
  id: string,
  remove: (objectKey: string) => Promise<void>,
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ key: attachments.objectKey })
      .from(attachments)
      .where(and(eq(attachments.id, id), eq(attachments.purpose, "avatar")))
      .for("update")
    if (!row) return false
    const [available] = await tx
      .select({ id: attachments.id })
      .from(attachments)
      .where(and(eq(attachments.id, id), unboundAvatar()))
    if (!available) return false
    await remove(row.key)
    await tx.delete(attachments).where(eq(attachments.id, id))
    return true
  })
}

export async function listOrphanAttachments(
  db: QueryDb,
  cutoff: Date,
  limit: number,
  ids?: string[],
) {
  return db
    .select({
      id: attachments.id,
      objectKey: attachments.objectKey,
      purpose: attachments.purpose,
    })
    .from(attachments)
    .where(
      and(
        isNull(attachments.messageId),
        lt(attachments.createdAt, cutoff),
        unboundAvatar(),
        ids?.length ? inArray(attachments.id, ids) : undefined,
      ),
    )
    .orderBy(asc(attachments.createdAt))
    .limit(limit)
}

export async function deleteAttachmentRecords(db: Database, ids: string[]) {
  if (!ids.length) return
  await db.delete(attachments).where(inArray(attachments.id, ids))
}

export async function insertReadyClones(
  db: Database,
  rows: {
    id: string
    uploaderActorId: string
    objectKey: string
    fileName: string
    declaredMime: string
    declaredSize: number
    sizeBytes: number
    mimeType: string
  }[],
) {
  if (!rows.length) return []
  return db
    .insert(attachments)
    .values(
      rows.map((row) => ({
        ...row,
        purpose: "chat" as const,
        state: "ready" as const,
        completedAt: sql`now()`,
      })),
    )
    .returning()
}

export async function deleteAttachmentRecordsByIds(
  db: Database,
  ids: readonly string[],
) {
  if (!ids.length) return
  await db.delete(attachments).where(inArray(attachments.id, [...ids]))
}

export async function findAuthorizedDownloadAttachment(
  db: Database,
  attachmentId: string,
  viewerActorId: string,
): Promise<AttachmentRow | null> {
  const row = await getAttachmentRecord(db, attachmentId)
  if (row?.state !== "ready") return null
  if (row.purpose === "avatar") return row
  const { conversationId, messageId } = row
  if (conversationId && messageId) {
    return db.transaction(async (tx) => {
      const access = await lockConversation(
        tx,
        conversationId,
        viewerActorId,
        "share",
      )
      const isUploader = row.uploaderActorId === viewerActorId
      if (!access && !isUploader) return null
      const [message] = await tx
        .select({ seq: messages.seq, status: messages.status })
        .from(messages)
        .where(
          and(
            eq(messages.id, messageId),
            eq(messages.conversationId, conversationId),
          ),
        )
        .limit(1)
      if (message?.status !== "completed") return null
      if (access && message.seq > access.membership.visibleAfterSeq) return row
      // Removed members lose access even if they originally uploaded the file.
      return null
    })
  }
  return row.uploaderActorId === viewerActorId ? row : null
}
