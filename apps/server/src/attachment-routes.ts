import {
  type Database,
  getAttachmentRecord,
  updateUserAvatarImage,
} from "@flockai/database"
import type { AttachmentService } from "@flockai/im"
import {
  attachmentInfoSchema,
  attachmentUploadInputSchema,
  attachmentUploadResponseSchema,
  avatarUpdateInputSchema,
  avatarUpdateResultSchema,
  conversationIdSchema,
} from "@flockai/protocol"
import type { Context, Hono, MiddlewareHandler } from "hono"
import { bodyLimit } from "hono/body-limit"
import type { AttachmentLimits } from "./config"
import {
  authenticated,
  failure,
  fromOrigin,
  type IdentityEnv,
  readJson,
} from "./identity-routes"

export type AttachmentRouteOptions = {
  service: AttachmentService
  limits: AttachmentLimits
}

export function mountAttachmentRoutes(
  app: Hono<IdentityEnv>,
  options: {
    auth: Parameters<typeof authenticated>[0]
    db: Database
    appOrigin: string
    attachments: AttachmentRouteOptions
  },
) {
  const { service, limits } = options.attachments
  const identity = authenticated(options.auth, options.db)
  const origin = fromOrigin(options.appOrigin)
  const maxBody = bodyLimit({
    maxSize: 4_096,
    onError: (c) =>
      failure(c, "PAYLOAD_TOO_LARGE", "Request body is too large", 413),
  })

  const counters = new Map<string, { hits: number; expires: number }>()
  let pruneAt = 0
  const limiter =
    (
      scope: string,
      maxHits: number,
      message: string,
    ): MiddlewareHandler<IdentityEnv> =>
    async (c, next) => {
      const now = Date.now()
      if (now >= pruneAt) {
        for (const [key, entry] of counters) {
          if (entry.expires <= now) counters.delete(key)
        }
        pruneAt = now + 10_000
      }
      const key = `${scope}:${c.get("identity").actor.id}`
      const previous = counters.get(key)
      const state =
        previous && previous.expires > now
          ? previous
          : { hits: 0, expires: now + 60_000 }
      if (state.hits >= maxHits || (!previous && counters.size >= 20_000)) {
        c.header(
          "Retry-After",
          String(Math.max(1, Math.ceil((state.expires - now) / 1_000))),
        )
        return failure(c, "RATE_LIMITED", message, 429)
      }
      state.hits++
      counters.set(key, state)
      await next()
    }

  const actorId = (c: Context<IdentityEnv>) => c.get("identity").actor.id
  const unavailable = (c: Context<IdentityEnv>) =>
    failure(
      c,
      "ATTACHMENT_STORAGE_UNAVAILABLE",
      "Attachment storage is temporarily unavailable",
      503,
    )
  const notFound = (c: Context<IdentityEnv>) =>
    failure(c, "ATTACHMENT_NOT_FOUND", "Attachment not found", 404)

  app.post(
    "/api/v1/attachments/upload",
    origin,
    maxBody,
    identity,
    limiter("upload", 60, "Too many attachment uploads"),
    async (c) => {
      const input = attachmentUploadInputSchema.safeParse(await readJson(c))
      if (!input.success)
        return failure(c, "INVALID_INPUT", "Invalid attachment metadata", 400)
      const result = await service.requestUpload(actorId(c), input.data)
      if (result.status === "avatar-image-required")
        return failure(
          c,
          "AVATAR_IMAGE_REQUIRED",
          "Avatar must be an image",
          400,
        )
      if (result.status === "too-large")
        return failure(
          c,
          "ATTACHMENT_TOO_LARGE",
          "File exceeds size limit",
          413,
        )
      if (result.status !== "ok") return unavailable(c)
      return c.json(attachmentUploadResponseSchema.parse(result.upload), 201)
    },
  )

  app.post(
    "/api/v1/attachments/:id/complete",
    origin,
    maxBody,
    identity,
    limiter("complete", 120, "Too many attachment completion requests"),
    async (c) => {
      const id = conversationIdSchema.safeParse(c.req.param("id"))
      if (!id.success)
        return failure(c, "INVALID_INPUT", "Invalid attachment ID", 400)
      const result = await service.completeUpload(actorId(c), id.data)
      switch (result.status) {
        case "ok":
          return c.json(attachmentInfoSchema.parse(result.attachment))
        case "missing":
          return notFound(c)
        case "unavailable":
          return unavailable(c)
        case "not-uploaded":
          return failure(
            c,
            "ATTACHMENT_NOT_UPLOADED",
            "Object is not uploaded yet",
            409,
          )
        case "too-large":
          return failure(
            c,
            "ATTACHMENT_TOO_LARGE",
            "Uploaded object exceeds size limit",
            413,
          )
        case "size-mismatch":
          return failure(
            c,
            "ATTACHMENT_SIZE_MISMATCH",
            "Uploaded object size does not match declaration",
            400,
          )
        case "type-mismatch":
          return failure(
            c,
            "ATTACHMENT_TYPE_MISMATCH",
            "File content does not match the allowed type",
            400,
          )
        case "rejected":
          return failure(
            c,
            "ATTACHMENT_REJECTED",
            "Attachment failed verification",
            409,
          )
      }
    },
  )

  app.get(
    "/api/v1/attachments/:id/download",
    identity,
    limiter(
      "download",
      limits.downloadsPerMinute,
      "Too many attachment downloads",
    ),
    async (c) => {
      const id = conversationIdSchema.safeParse(c.req.param("id"))
      if (!id.success)
        return failure(c, "INVALID_INPUT", "Invalid attachment ID", 400)
      const result = await service.downloadUrl(
        actorId(c),
        id.data,
        c.req.query("download") === "1",
      )
      if (result.status === "missing") return notFound(c)
      if (result.status !== "ok") return unavailable(c)
      c.header("Cache-Control", "private, no-store")
      return c.redirect(result.url, 302)
    },
  )

  app.post(
    "/api/v1/me/avatar",
    origin,
    maxBody,
    identity,
    limiter("avatar", 30, "Too many avatar updates"),
    async (c) => {
      const input = avatarUpdateInputSchema.safeParse(await readJson(c))
      if (!input.success)
        return failure(c, "INVALID_INPUT", "Invalid avatar input", 400)
      const row = await getAttachmentRecord(options.db, input.data.attachmentId)
      if (
        !row ||
        row.uploaderActorId !== actorId(c) ||
        row.state !== "ready" ||
        row.purpose !== "avatar" ||
        !row.mimeType?.startsWith("image/")
      ) {
        return failure(
          c,
          "ATTACHMENT_NOT_USABLE",
          "Avatar image is not ready",
          400,
        )
      }
      const imageUrl = `/api/v1/attachments/${row.id}/download`
      await updateUserAvatarImage(
        options.db,
        c.get("identity").user.id,
        imageUrl,
      )
      return c.json(avatarUpdateResultSchema.parse({ image: imageUrl }))
    },
  )
}
