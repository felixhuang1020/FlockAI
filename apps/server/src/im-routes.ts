import type { Auth } from "@flockai/auth"
import type { Database } from "@flockai/database"
import type { Im } from "@flockai/im"
import {
  contactQuerySchema,
  conversationIdSchema,
  conversationListQuerySchema,
  conversationsPath,
  directInputSchema,
  friendInputSchema,
  friendListQuerySchema,
  friendResponseSchema,
  groupInputSchema,
  historyQuerySchema,
  conversationPreferencesInputSchema,
  conversationDetailSchema,
  conversationSchema,
  forwardMessagesInputSchema,
  groupSharedQuerySchema,
  inviteMemberSchema,
  maxAttachmentCountPerMessage,
  messageSearchQuerySchema,
  reactionInputSchema,
  readInputSchema,
  roleUpdateSchema,
  sendMessageSchema,
  updateGroupSchema,
} from "@flockai/protocol"
import type { Context, Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import { createMiddleware } from "hono/factory"
import { z } from "zod"
import {
  type AttachmentRouteOptions,
  mountAttachmentRoutes,
} from "./attachment-routes"
import { mountAgentRoutes } from "./agent-routes"
import {
  type ModelConnectionRouteOptions,
  mountModelConnectionRoutes,
} from "./model-connection-routes"
import type { ImConfig } from "./config"
import {
  authenticated,
  failure,
  fromOrigin,
  type IdentityEnv,
  readJson,
} from "./identity-routes"

function missing(c: Context<IdentityEnv>) {
  return failure(c, "CONVERSATION_NOT_FOUND", "Conversation not found", 404)
}

function invalid(c: Context<IdentityEnv>) {
  return failure(
    c,
    "INVALID_INPUT",
    "Invalid conversation or message request",
    400,
  )
}

export function mountImRoutes(
  app: Hono<IdentityEnv>,
  {
    auth,
    db,
    appOrigin,
    im,
    limits,
    attachments,
    modelConnections,
  }: {
    auth: Auth
    db: Database
    appOrigin: string
    im: Im
    limits: ImConfig
    attachments?: AttachmentRouteOptions
    modelConnections?: ModelConnectionRouteOptions
  },
) {
  const identity = authenticated(auth, db)
  const origin = fromOrigin(appOrigin)
  const maxBody = bodyLimit({
    maxSize: 25_000,
    onError: (c) =>
      failure(c, "PAYLOAD_TOO_LARGE", "Request body is too large", 413),
  })

  const traffic = new Map<string, { hits: number; expires: number }>()
  let pruneAt = 0
  const limitWrites = createMiddleware<IdentityEnv>(async (c, next) => {
    const actorId = c.get("identity").actor.id
    const now = Date.now()
    if (now >= pruneAt) {
      for (const [key, entry] of traffic) {
        if (entry.expires <= now) traffic.delete(key)
      }
      pruneAt = now + 5_000
    }

    const previous = traffic.get(actorId)
    const state =
      previous && previous.expires > now
        ? previous
        : { hits: 0, expires: now + 60_000 }
    if (
      state.hits >= limits.writesPerMinute ||
      (!previous && traffic.size >= 10_000)
    ) {
      c.header("Retry-After", String(Math.ceil((state.expires - now) / 1_000)))
      return failure(c, "RATE_LIMITED", "Too many conversation writes", 429)
    }
    state.hits++
    traffic.set(actorId, state)
    await next()
  })

  app.get(conversationsPath, identity, async (c) => {
    const query = conversationListQuerySchema.safeParse(c.req.query())
    if (!query.success) return invalid(c)
    return c.json(
      await im.list(
        c.get("identity").actor.id,
        query.data.limit ?? limits.pageSize,
        query.data.afterId,
        query.data.cursor,
        query.data.scope === "all",
        {
          archivedOnly: query.data.archived === "1",
          ...(query.data.offset !== undefined
            ? { offset: query.data.offset }
            : {}),
        },
      ),
    )
  })

  app.post(
    conversationsPath,
    origin,
    maxBody,
    identity,
    limitWrites,
    async (c) => {
      const input = z
        .union([directInputSchema, groupInputSchema])
        .safeParse(await readJson(c))
      const actorId = c.get("identity").actor.id
      if (!input.success) return invalid(c)
      if ("type" in input.data) {
        const peers = [...new Set(input.data.peerActorIds)]
        const agentIds = [...new Set(input.data.agentActorIds ?? [])]
        if (
          peers.includes(actorId) ||
          peers.length + agentIds.length > 63 ||
          peers.some((id) => agentIds.includes(id))
        )
          return invalid(c)
        const group = await im.startGroup(
          actorId,
          input.data.title,
          peers,
          agentIds,
          input.data.agentDataNoticeAccepted === true,
        )
        return group
          ? c.json(group, 201)
          : failure(
              c,
              agentIds.length
                ? "AGENT_INVITE_FORBIDDEN"
                : "INVITE_REQUIRES_FRIEND",
              agentIds.length
                ? "Only your own enabled Agents can be added to a group"
                : "Invitations require accepted friends",
              403,
            )
      }
      if (input.data.peerActorId === actorId) return invalid(c)
      const result = await im.startDirect(actorId, input.data.peerActorId)
      return result
        ? c.json(result)
        : failure(c, "ACTOR_NOT_FOUND", "Actor not found", 404)
    },
  )

  const actor = (c: Context<IdentityEnv>) => c.get("identity").actor.id
  const write = [origin, maxBody, identity, limitWrites] as const
  if (attachments)
    mountAttachmentRoutes(app, {
      auth,
      db,
      appOrigin,
      attachments,
    })
  mountAgentRoutes(app, db, im, identity, write)
  mountModelConnectionRoutes(app, db, identity, write, modelConnections)
  const memberResult = (c: Context<IdentityEnv>, status: string) => {
    if (status === "missing") return missing(c)
    if (status === "full") return failure(c, "GROUP_FULL", "Group is full", 409)
    if (status === "notice-required")
      return failure(
        c,
        "AGENT_DATA_NOTICE_REQUIRED",
        "Acknowledge AI data processing scope before adding an Agent",
        400,
      )
    if (status === "agent-archived")
      return failure(c, "AGENT_ARCHIVED", "Agent is archived", 409)
    if (status === "forbidden")
      return failure(c, "NOT_ALLOWED", "Member change is not allowed", 403)
    return c.json({ ok: true })
  }

  app.get("/api/v1/users", identity, limitWrites, async (c) => {
    const query = contactQuerySchema.safeParse(c.req.query())
    if (!query.success) return invalid(c)
    return c.json({
      items: await im.contacts(
        actor(c),
        query.data.query,
        query.data.limit ?? 15,
      ),
    })
  })
  app.get("/api/v1/friendships", identity, async (c) => {
    const query = friendListQuerySchema.safeParse(c.req.query())
    if (!query.success) return invalid(c)
    return c.json(
      await im.friends(
        actor(c),
        query.data.limit ?? limits.pageSize,
        query.data.afterId,
      ),
    )
  })
  app.post("/api/v1/friendships", ...write, async (c) => {
    const input = friendInputSchema.safeParse(await readJson(c))
    if (!input.success || input.data.actorId === actor(c)) return invalid(c)
    const result = await im.requestFriend(actor(c), input.data.actorId)
    return result
      ? c.json({ ok: true })
      : failure(c, "ACTOR_NOT_FOUND", "Actor not found", 404)
  })
  app.patch("/api/v1/friendships/:id", ...write, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("id"))
    const input = friendResponseSchema.safeParse(await readJson(c))
    if (!id.success || !input.success) return invalid(c)
    const result = await im.respondToFriend(
      id.data,
      actor(c),
      input.data.status,
    )
    return result
      ? c.json({ ok: true })
      : failure(c, "FRIEND_REQUEST_NOT_FOUND", "Friend request not found", 404)
  })

  const detailPath = `${conversationsPath}/:conversationId`
  app.get(detailPath, identity, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    if (!id.success) return invalid(c)
    const result = await im.detail(id.data, actor(c))
    return result ? c.json(result) : missing(c)
  })
  app.patch(`${detailPath}/preferences`, ...write, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    const input = conversationPreferencesInputSchema.safeParse(
      await readJson(c),
    )
    if (!id.success || !input.success) return invalid(c)
    const result = await im.updatePreferences(id.data, actor(c), input.data)
    return result ? c.json(conversationSchema.parse(result)) : missing(c)
  })
  app.patch(detailPath, ...write, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    const input = updateGroupSchema.safeParse(await readJson(c))
    if (!id.success || !input.success) return invalid(c)
    const result = await im.updateGroup(id.data, actor(c), input.data)
    if (result.status === "forbidden")
      return failure(c, "NOT_ALLOWED", "Group update is not allowed", 403)
    if (result.status === "invalid-avatar")
      return failure(
        c,
        "ATTACHMENT_NOT_USABLE",
        "Group avatar is not a verified image uploaded by you",
        400,
      )
    return result.status === "ok"
      ? c.json(conversationDetailSchema.parse(result.detail))
      : missing(c)
  })
  app.get(`${detailPath}/shared`, identity, limitWrites, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    const query = groupSharedQuerySchema.safeParse(c.req.query())
    if (!id.success || !query.success) return invalid(c)
    if (!(await im.isMember(id.data, actor(c)))) return missing(c)
    return c.json(await im.shared(id.data, actor(c), query.data))
  })
  app.post(`${detailPath}/members`, ...write, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    const input = inviteMemberSchema.safeParse(await readJson(c))
    if (!id.success || !input.success) return invalid(c)
    return memberResult(
      c,
      await im.changeMember(id.data, actor(c), input.data.actorId, "invite", {
        noticeAccepted: input.data.agentDataNoticeAccepted === true,
      }),
    )
  })
  app.delete(`${detailPath}/members/:actorId`, ...write, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    const target = conversationIdSchema.safeParse(c.req.param("actorId"))
    if (!id.success || !target.success) return invalid(c)
    return memberResult(
      c,
      await im.changeMember(id.data, actor(c), target.data, "remove"),
    )
  })
  app.patch(`${detailPath}/members/:actorId`, ...write, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    const target = conversationIdSchema.safeParse(c.req.param("actorId"))
    const input = roleUpdateSchema.safeParse(await readJson(c))
    if (!id.success || !target.success || !input.success) return invalid(c)
    return memberResult(
      c,
      await im.changeMember(id.data, actor(c), target.data, input.data.role),
    )
  })
  app.post(`${detailPath}/read`, ...write, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    const input = readInputSchema.safeParse(await readJson(c))
    if (!id.success || !input.success) return invalid(c)
    const result = await im.markRead(id.data, actor(c), input.data.seq)
    if (result.status === "missing") return missing(c)
    if (result.status === "invalid")
      return failure(c, "INVALID_READ_CURSOR", "Message is not visible", 400)
    return c.json({ lastReadSeq: result.lastReadSeq })
  })

  const messagePath = `${conversationsPath}/:conversationId/messages`
  app.get(messagePath, identity, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    const query = historyQuerySchema.safeParse(c.req.query())
    if (!id.success || !query.success) return invalid(c)
    const result = await im.history(
      id.data,
      c.get("identity").actor.id,
      query.data,
      query.data.limit ?? limits.pageSize,
    )
    return result ? c.json(result) : missing(c)
  })

  app.post(messagePath, origin, maxBody, identity, limitWrites, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    const input = sendMessageSchema.safeParse(await readJson(c))
    if (
      !id.success ||
      !input.success ||
      input.data.text.length > limits.messageLength ||
      (input.data.attachmentIds?.length ?? 0) >
        (attachments?.limits.maxPerMessage ?? maxAttachmentCountPerMessage)
    )
      return invalid(c)
    if (input.data.attachmentIds?.length && !attachments)
      return failure(
        c,
        "ATTACHMENT_STORAGE_UNAVAILABLE",
        "Attachment storage is not configured",
        503,
      )
    const result = await im.send(
      id.data,
      c.get("identity").actor.id,
      input.data,
    )
    if (result.status === "missing") return missing(c)
    if (result.status === "invalid-attachment")
      return failure(
        c,
        "ATTACHMENT_NOT_USABLE",
        "Attachment is not verified, already used, or not owned by you",
        400,
      )
    if (result.status === "invalid-reply")
      return failure(
        c,
        "REPLY_NOT_VISIBLE",
        "Referenced message is not visible",
        400,
      )
    if (result.status === "agent-archived")
      return failure(c, "AGENT_ARCHIVED", "Agent is archived", 409)
    if (result.status === "invalid-mention")
      return failure(
        c,
        "MENTION_NOT_VISIBLE",
        "Mentioned actor is not an active conversation member",
        400,
      )
    if (result.status === "conflict")
      return failure(
        c,
        "MESSAGE_ID_CONFLICT",
        "Message ID already used for different content",
        409,
      )
    return c.json(result.message)
  })

  app.get(`${messagePath}/search`, identity, limitWrites, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    const query = messageSearchQuerySchema.safeParse(c.req.query())
    if (!id.success || !query.success) return invalid(c)
    if (!(await im.isMember(id.data, actor(c)))) return missing(c)
    const result = await im.search(
      actor(c),
      query.data.q,
      query.data.limit ?? 20,
      {
        conversationId: id.data,
        ...(query.data.beforeSeq ? { beforeSeq: query.data.beforeSeq } : {}),
      },
    )
    return c.json(result)
  })

  app.get("/api/v1/search/messages", identity, limitWrites, async (c) => {
    const query = messageSearchQuerySchema.safeParse(c.req.query())
    if (!query.success) return invalid(c)
    return c.json(
      await im.search(actor(c), query.data.q, query.data.limit ?? 30),
    )
  })

  app.post(`${messagePath}/:messageId/recall`, ...write, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    const messageId = conversationIdSchema.safeParse(c.req.param("messageId"))
    if (!id.success || !messageId.success) return invalid(c)
    const result = await im.recall(
      id.data,
      messageId.data,
      actor(c),
      limits.recallWindowHours,
    )
    if (result.status === "missing")
      return failure(c, "MESSAGE_NOT_FOUND", "Message not found", 404)
    if (result.status === "forbidden")
      return failure(
        c,
        "MESSAGE_RECALL_FORBIDDEN",
        "Message recall is not allowed",
        403,
      )
    if (result.status === "expired")
      return failure(
        c,
        "MESSAGE_RECALL_EXPIRED",
        "Message recall window expired",
        409,
      )
    return c.json(result.message)
  })

  app.put(`${messagePath}/:messageId/reactions`, ...write, async (c) => {
    const id = conversationIdSchema.safeParse(c.req.param("conversationId"))
    const messageId = conversationIdSchema.safeParse(c.req.param("messageId"))
    const input = reactionInputSchema.safeParse(await readJson(c))
    if (!id.success || !messageId.success || !input.success) return invalid(c)
    const result = await im.react(
      id.data,
      messageId.data,
      actor(c),
      input.data.emoji,
      input.data.active,
    )
    if (result.status !== "ok")
      return failure(c, "MESSAGE_NOT_FOUND", "Message not found", 404)
    return c.json(result.result)
  })

  app.post(`${messagePath}/forward`, ...write, async (c) => {
    const targetId = conversationIdSchema.safeParse(
      c.req.param("conversationId"),
    )
    const input = forwardMessagesInputSchema.safeParse(await readJson(c))
    if (!targetId.success || !input.success) return invalid(c)
    const result = await im.forward(
      targetId.data,
      actor(c),
      input.data.messageIds,
      attachments?.service,
    )
    if (result.status !== "ok") return missing(c)
    return c.json(result.result)
  })
}
