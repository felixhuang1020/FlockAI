import {
  type AttachmentRow,
  attachmentRowsForMessages,
  completeAttachmentRecord,
  type Database,
  deleteAttachmentRecords,
  deleteAttachmentRecordsByIds,
  deleteOrphanAvatar,
  findAuthorizedDownloadAttachment,
  getAttachmentRecord,
  insertAttachmentRecord,
  insertReadyClones,
  listOrphanAttachments,
  rejectAttachmentRecord,
} from "@flockai/database"
import {
  type AttachmentInfo,
  type AttachmentMime,
  attachmentMimeTypes,
} from "@flockai/protocol"

export interface AttachmentStorage {
  ensureBucket(): Promise<void>
  checkBucket(): Promise<boolean>
  presignUpload(objectKey: string, expiresInSeconds: number): Promise<string>
  presignDownload(
    objectKey: string,
    responseMime: string,
    expiresInSeconds: number,
  ): Promise<string>
  stat(objectKey: string): Promise<{ size: number } | null>
  readHead(objectKey: string, byteCount: number): Promise<Uint8Array>
  readAll(objectKey: string): Promise<Uint8Array>
  writeObject(objectKey: string, bytes: Uint8Array): Promise<void>
  deleteObject(objectKey: string): Promise<void>
}

export const allowedAttachmentMimes: readonly string[] = attachmentMimeTypes

export function attachmentKind(
  mime: string | null | undefined,
): "image" | "file" {
  return mime?.startsWith("image/") ? "image" : "file"
}

export function attachmentInfoFromRow(row: AttachmentRow): AttachmentInfo {
  const mime = row.mimeType as AttachmentMime
  return {
    id: row.id,
    fileName: row.fileName,
    mimeType: mime,
    sizeBytes: row.sizeBytes ?? row.declaredSize,
    kind: attachmentKind(mime),
  }
}

export function sanitizeFileName(raw: string): string {
  const base = raw.replace(/\\/g, "/").split("/").pop() ?? ""
  const withoutControls = Array.from(base)
    .filter((char) => {
      const code = char.charCodeAt(0)
      return code >= 32 && code !== 127
    })
    .join("")
  const cleaned = withoutControls
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .trim()
  const codePoints = Array.from(cleaned)
  if (codePoints.length <= 200 && cleaned.length > 0) return cleaned
  const sliced = codePoints.slice(0, 200).join("").replace(/\.+$/g, "")
  return sliced || "attachment"
}

function startsWithBytes(bytes: Uint8Array, signature: number[]): boolean {
  if (bytes.length < signature.length) return false
  return signature.every((value, index) => bytes[index] === value)
}

function asciiAt(bytes: Uint8Array, offset: number, value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    if (bytes[offset + i] !== value.charCodeAt(i)) return false
  }
  return true
}

export function matchesBinaryMagic(
  declaredMime: AttachmentMime,
  head: Uint8Array,
): boolean {
  switch (declaredMime) {
    case "image/png":
      return startsWithBytes(
        head,
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      )
    case "image/jpeg":
      return startsWithBytes(head, [0xff, 0xd8, 0xff])
    case "image/gif":
      return asciiAt(head, 0, "GIF87a") || asciiAt(head, 0, "GIF89a")
    case "image/webp":
      return asciiAt(head, 0, "RIFF") && asciiAt(head, 8, "WEBP")
    case "application/pdf": {
      const limit = Math.min(head.length, 1024)
      for (let i = 0; i + 5 <= limit; i++) {
        if (asciiAt(head, i, "%PDF-")) return true
      }
      return false
    }
    case "text/plain":
      return true
  }
}

export function isSafePlainText(bytes: Uint8Array): boolean {
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return false
  }
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code === 9 || code === 10 || code === 13) continue
    if (code < 32 || code === 127) return false
  }
  return true
}

export type AttachmentServiceConfig = {
  maxBytes: number
  uploadUrlTtlSeconds: number
  downloadUrlTtlSeconds: number
}

export type UploadFailure = "too-large" | "storage-unavailable"
export type CompleteFailure =
  | "missing"
  | "unavailable"
  | "not-uploaded"
  | "too-large"
  | "size-mismatch"
  | "type-mismatch"
  | "rejected"

export function createAttachmentService(
  db: Database,
  storage: AttachmentStorage | undefined,
  config: AttachmentServiceConfig,
) {
  return {
    async requestUpload(
      uploaderActorId: string,
      input: {
        fileName: string
        contentType: AttachmentMime
        sizeBytes: number
        purpose?: "chat" | "avatar"
      },
    ) {
      if (!storage) return { status: "unavailable" } as const
      if (input.purpose === "avatar" && !input.contentType.startsWith("image/"))
        return { status: "avatar-image-required" } as const
      if (input.sizeBytes > config.maxBytes)
        return { status: "too-large" } as const
      const id = crypto.randomUUID()
      const objectKey = `attachments/${uploaderActorId}/${id}`
      try {
        const url = await storage.presignUpload(
          objectKey,
          config.uploadUrlTtlSeconds,
        )
        const expiresAt = new Date(
          Date.now() + config.uploadUrlTtlSeconds * 1000,
        ).toISOString()
        const row = await insertAttachmentRecord(db, {
          uploaderActorId,
          objectKey,
          fileName: sanitizeFileName(input.fileName),
          declaredMime: input.contentType,
          declaredSize: input.sizeBytes,
          ...(input.purpose ? { purpose: input.purpose } : {}),
        })
        return {
          status: "ok" as const,
          upload: {
            id: row.id,
            uploadUrl: url,
            expiresAt,
            maxSizeBytes: config.maxBytes,
          },
        }
      } catch {
        return { status: "unavailable" } as const
      }
    },

    async completeUpload(
      uploaderActorId: string,
      attachmentId: string,
    ): Promise<
      { status: "ok"; attachment: AttachmentInfo } | { status: CompleteFailure }
    > {
      const record = await getAttachmentRecord(db, attachmentId)
      if (!record || record.uploaderActorId !== uploaderActorId)
        return { status: "missing" }
      if (record.state === "ready")
        return { status: "ok", attachment: attachmentInfoFromRow(record) }
      if (record.state === "rejected") return { status: "rejected" }
      if (!storage) throw new Error("Attachment storage is not configured")

      try {
        const stat = await storage.stat(record.objectKey)
        if (!stat) return { status: "not-uploaded" }
        if (stat.size > config.maxBytes) {
          await storage.deleteObject(record.objectKey).catch(() => undefined)
          await rejectAttachmentRecord(db, attachmentId, uploaderActorId)
          return { status: "too-large" }
        }
        if (stat.size <= 0 || stat.size !== record.declaredSize) {
          await storage.deleteObject(record.objectKey).catch(() => undefined)
          await rejectAttachmentRecord(db, attachmentId, uploaderActorId)
          return { status: "size-mismatch" }
        }

        const declaredMime = record.declaredMime as AttachmentMime
        const verifiedMime =
          declaredMime === "text/plain"
            ? isSafePlainText(await storage.readAll(record.objectKey))
              ? declaredMime
              : null
            : await storage
                .readHead(record.objectKey, Math.min(stat.size, 1024))
                .then((head) =>
                  matchesBinaryMagic(declaredMime, head) ? declaredMime : null,
                )

        if (!verifiedMime) {
          await storage.deleteObject(record.objectKey).catch(() => undefined)
          await rejectAttachmentRecord(db, attachmentId, uploaderActorId)
          return { status: "type-mismatch" }
        }

        const completed = await completeAttachmentRecord(
          db,
          attachmentId,
          uploaderActorId,
          { sizeBytes: stat.size, mimeType: verifiedMime },
        )
        if (completed)
          return { status: "ok", attachment: attachmentInfoFromRow(completed) }
        const current = await getAttachmentRecord(db, attachmentId)
        if (current?.state === "ready")
          return { status: "ok", attachment: attachmentInfoFromRow(current) }
        return { status: "rejected" }
      } catch {
        return { status: "unavailable" }
      }
    },

    async downloadUrl(
      viewerActorId: string,
      attachmentId: string,
      forceDownload: boolean,
    ) {
      if (!storage) return { status: "unavailable" } as const
      const row = await findAuthorizedDownloadAttachment(
        db,
        attachmentId,
        viewerActorId,
      )
      if (!row) return { status: "missing" } as const
      const mime = attachmentInfoFromRow(row).mimeType
      const responseMime =
        !forceDownload && mime.startsWith("image/")
          ? mime
          : "application/octet-stream"
      try {
        const url = await storage.presignDownload(
          row.objectKey,
          responseMime,
          config.downloadUrlTtlSeconds,
        )
        return { status: "ok" as const, url }
      } catch {
        return { status: "unavailable" } as const
      }
    },

    async cloneForForward(
      uploaderActorId: string,
      sources: AttachmentRow[],
    ): Promise<
      { status: "ok"; items: AttachmentRow[] } | { status: "unavailable" }
    > {
      if (!storage) return { status: "unavailable" }
      const prepared: {
        id: string
        objectKey: string
        fileName: string
        declaredMime: string
        declaredSize: number
        sizeBytes: number
        mimeType: string
        bytes: Uint8Array
      }[] = []
      try {
        for (const source of sources) {
          if (!source.mimeType || source.sizeBytes === null) continue
          const id = crypto.randomUUID()
          const bytes = await storage.readAll(source.objectKey)
          prepared.push({
            id,
            objectKey: `attachments/${uploaderActorId}/${id}`,
            fileName: source.fileName,
            declaredMime: source.mimeType,
            declaredSize: bytes.length,
            sizeBytes: bytes.length,
            mimeType: source.mimeType,
            bytes,
          })
        }
        for (const item of prepared) {
          await storage.writeObject(item.objectKey, item.bytes)
        }
        const items = await insertReadyClones(
          db,
          prepared.map(({ bytes: _bytes, ...record }) => ({
            ...record,
            uploaderActorId,
          })),
        )
        return { status: "ok" as const, items }
      } catch {
        const ids = prepared.map((item) => item.id)
        await deleteAttachmentRecordsByIds(db, ids).catch(() => undefined)
        for (const item of prepared) {
          await storage.deleteObject(item.objectKey).catch(() => undefined)
        }
        return { status: "unavailable" as const }
      }
    },

    async discardClones(items: AttachmentRow[]) {
      if (!storage || !items.length) return
      await deleteAttachmentRecordsByIds(
        db,
        items.map((item) => item.id),
      )
      for (const item of items) {
        await storage.deleteObject(item.objectKey).catch(() => undefined)
      }
    },

    storageReady: () =>
      storage ? storage.checkBucket() : Promise.resolve(false),

    attachmentsByMessage: (messageIds: string[]) =>
      attachmentRowsForMessages(db, messageIds),
  }
}

export type AttachmentService = ReturnType<typeof createAttachmentService>

export async function cleanupOrphanAttachments(
  db: Database,
  storage: AttachmentStorage,
  options: { olderThanMs: number; batchSize?: number; maxBatches?: number },
) {
  const cutoff = new Date(Date.now() - options.olderThanMs)
  const batchSize = options.batchSize ?? 200
  const maxBatches = options.maxBatches ?? 10
  let deleted = 0
  let failed = 0
  for (let batch = 0; batch < maxBatches; batch++) {
    const rows = await listOrphanAttachments(db, cutoff, batchSize)
    if (!rows.length) break
    const removedIds: string[] = []
    for (const row of rows) {
      try {
        if (row.purpose === "avatar") {
          if (
            await deleteOrphanAvatar(db, row.id, (key) =>
              storage.deleteObject(key),
            )
          )
            deleted++
        } else {
          await storage.deleteObject(row.objectKey)
          removedIds.push(row.id)
        }
      } catch {
        failed++
      }
    }
    await deleteAttachmentRecords(db, removedIds)
    deleted += removedIds.length
    if (rows.length < batchSize || failed > 0) break
  }
  return { deleted, failed }
}
