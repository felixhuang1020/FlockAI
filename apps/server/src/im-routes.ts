import type { Auth } from "@flockai/auth"
import type { Database } from "@flockai/database"
import type { Im } from "@flockai/im"
import {
  conversationIdSchema,
  conversationListQuerySchema,
  conversationsPath,
  directInputSchema,
  historyQuerySchema,
  sendMessageSchema,
} from "@flockai/protocol"
import type { Context, Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import { createMiddleware } from "hono/factory"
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
  }: {
    auth: Auth
    db: Database
    appOrigin: string
    im: Im
    limits: ImConfig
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
      const input = directInputSchema.safeParse(await readJson(c))
      const actorId = c.get("identity").actor.id
      if (!input.success || input.data.peerActorId === actorId)
        return invalid(c)
      const result = await im.startDirect(actorId, input.data.peerActorId)
      return result
        ? c.json(result)
        : failure(c, "ACTOR_NOT_FOUND", "Actor not found", 404)
    },
  )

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
      input.data.text.length > limits.messageLength
    )
      return invalid(c)
    const result = await im.send(
      id.data,
      c.get("identity").actor.id,
      input.data,
    )
    if (result.status === "missing") return missing(c)
    if (result.status === "conflict")
      return failure(
        c,
        "MESSAGE_ID_CONFLICT",
        "Message ID already used for different text",
        409,
      )
    return c.json(result.message)
  })
}
