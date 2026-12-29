import type { Auth } from "@flockai/auth"
import {
  type Database,
  ensureHumanActor,
  listActiveMembers,
} from "@flockai/database"
import type { Im } from "@flockai/im"
import {
  type ImEvent,
  imSocketPath,
  type SocketOutput,
  socketInputSchema,
} from "@flockai/protocol"
import { upgradeWebSocket } from "@hono/bun"
import type { Context, Hono } from "hono"
import { createMiddleware } from "hono/factory"
import type { WSContext } from "hono/ws"
import type { ImConfig } from "./config"
import { failure, type IdentityEnv } from "./identity-routes"

type SocketIdentity = {
  actorId: string
  sessionId: string
  headers: Headers
}

type Connection = SocketIdentity & {
  ws: WSContext
  conversationId?: string
  revision: number
  groupIm: boolean
  agentDm: boolean
  runSnapshots: Map<string, { revision: number; output: string }>
  frames: number
  windowEnd: number
  typingCount: number
  typingWindowEnd: number
}

type SocketEnv = {
  Variables: IdentityEnv["Variables"] & { socketIdentity: SocketIdentity }
}

export function createRealtime({
  auth,
  db,
  im,
  appOrigin,
  limits,
}: {
  auth: Auth
  db: Database
  im: Im
  appOrigin: string
  limits: ImConfig
}) {
  const actors = new Map<string, Set<Connection>>()
  let size = 0

  function remove(connection: Connection) {
    const sockets = actors.get(connection.actorId)
    if (!sockets?.delete(connection)) return
    size--
    connection.revision++
    if (!sockets.size) actors.delete(connection.actorId)
  }

  function close(connection: Connection, code: number, reason: string) {
    remove(connection)
    connection.ws.close(code, reason)
  }

  function emit(connection: Connection, frame: SocketOutput) {
    if (actors.get(connection.actorId)?.has(connection))
      connection.ws.send(JSON.stringify(frame))
  }

  async function validate(connection: Connection) {
    const current = await auth.api.getSession({ headers: connection.headers })
    if (current?.session.id !== connection.sessionId) {
      close(connection, 4401, "Session expired")
      return false
    }
    return true
  }

  const handshake = createMiddleware<SocketEnv>(async (c, next) => {
    if (c.req.header("Origin") !== appOrigin || new URL(c.req.url).search) {
      return failure(
        c,
        "ORIGIN_NOT_ALLOWED",
        "WebSocket handshake is not allowed",
        403,
      )
    }
    const headers = new Headers()
    const cookie = c.req.header("Cookie")
    if (cookie) headers.set("Cookie", cookie)
    const session = await auth.api.getSession({ headers })
    if (!session)
      return failure(c, "UNAUTHENTICATED", "Sign in is required", 401)
    const actor = await ensureHumanActor(db, session.user.id)
    if (
      size >= limits.maxSockets ||
      (actors.get(actor.id)?.size ?? 0) >= limits.socketsPerActor
    ) {
      return failure(c, "RATE_LIMITED", "Too many WebSocket connections", 429)
    }
    c.set("socketIdentity", {
      actorId: actor.id,
      sessionId: session.session.id,
      headers,
    })
    await next()
  })

  const socket = upgradeWebSocket((c: Context<SocketEnv>) => {
    const identity = c.get("socketIdentity")
    let connection: Connection | undefined
    return {
      onOpen(_event, ws) {
        const sockets = actors.get(identity.actorId) ?? new Set<Connection>()
        if (
          size >= limits.maxSockets ||
          sockets.size >= limits.socketsPerActor
        ) {
          ws.close(1013, "Too many connections")
          return
        }
        connection = {
          ...identity,
          ws,
          revision: 0,
          groupIm: false,
          agentDm: false,
          runSnapshots: new Map(),
          frames: 0,
          windowEnd: Date.now() + 10_000,
          typingCount: 0,
          typingWindowEnd: Date.now() + 10_000,
        }
        sockets.add(connection)
        actors.set(identity.actorId, sockets)
        size++
        emit(connection, { type: "ready" })
      },

      async onMessage(event) {
        const active = connection
        if (!active) return
        let raw: unknown
        if (typeof event.data === "string") {
          try {
            raw = JSON.parse(event.data)
          } catch {
            raw = undefined
          }
        }
        if (
          raw &&
          typeof raw === "object" &&
          (raw as { type?: unknown }).type === "typing"
        ) {
          const now = Date.now()
          if (now >= active.typingWindowEnd) {
            active.typingCount = 0
            active.typingWindowEnd = now + 10_000
          }
          if (active.typingCount >= 10) return
          active.typingCount++
          const parsedTyping = socketInputSchema.safeParse(raw)
          if (!parsedTyping.success || parsedTyping.data.type !== "typing") {
            emit(active, { type: "error", code: "INVALID_FRAME" })
            return
          }
          if (active.conversationId !== parsedTyping.data.conversationId) return
          const conversationId = parsedTyping.data.conversationId
          const isTyping = parsedTyping.data.isTyping
          if (!(await validate(active))) return
          const members = await listActiveMembers(db, conversationId)
          const sender = members.find((m) => m.actorId === active.actorId)
          if (!sender) return
          const memberIds = new Set(members.map((m) => m.actorId))
          const targets: Connection[] = []
          for (const [actorId, sockets] of actors) {
            if (actorId === active.actorId || !memberIds.has(actorId)) continue
            for (const conn of sockets) {
              if (conn.conversationId === conversationId) targets.push(conn)
            }
          }
          await Promise.all(
            targets.map(async (conn) => {
              if (!(await validate(conn))) return
              if (
                conn.conversationId === conversationId &&
                memberIds.has(conn.actorId)
              )
                emit(conn, {
                  type: "typing",
                  conversationId,
                  actorId: active.actorId,
                  name: sender.name.slice(0, 80),
                  isTyping,
                  occurredAt: new Date().toISOString(),
                })
            }),
          )
          return
        }
        if (Date.now() >= active.windowEnd) {
          active.frames = 0
          active.windowEnd = Date.now() + 10_000
        }
        if (++active.frames > 40) {
          close(active, 1008, "Too many frames")
          return
        }

        const parsed = socketInputSchema.safeParse(raw)
        if (!parsed.success) {
          emit(active, { type: "error", code: "INVALID_FRAME" })
          return
        }
        const frame = parsed.data
        if (frame.type === "hello") {
          active.groupIm = frame.capabilities.includes("group-im")
          active.agentDm = frame.capabilities.includes("agent-dm")
          return
        }
        if (frame.type === "ping") {
          if (await validate(active)) emit(active, { type: "pong" })
          return
        }

        const revision = ++active.revision
        active.conversationId = undefined
        active.runSnapshots.clear()
        if (frame.type === "unsubscribe" || frame.type === "typing") return
        if (!(await validate(active))) return
        const allowed = await im.subscribe(
          frame.conversationId,
          active.actorId,
          (membershipVersion) => {
            if (revision !== active.revision) return
            active.conversationId = frame.conversationId
            emit(active, {
              type: "subscribed",
              conversationId: frame.conversationId,
              requestId: frame.requestId,
              membershipVersion,
            })
          },
        )
        if (!allowed && revision === active.revision) {
          emit(active, {
            type: "error",
            code: "CONVERSATION_NOT_FOUND",
            requestId: frame.requestId,
          })
        }
      },

      onClose() {
        if (connection) remove(connection)
      },

      onError() {
        if (connection) close(connection, 1011, "Connection failed")
      },
    }
  })

  return {
    mount(app: Hono<IdentityEnv>) {
      app.get(imSocketPath, handshake, socket)
    },
    async publish(event: ImEvent, memberIds: string[]) {
      const recipients = memberIds.flatMap((actorId) => [
        ...(actors.get(actorId) ?? []),
      ])
      await Promise.all(
        recipients.map(async (connection) => {
          if (
            event.type === "agent.run.updated" &&
            (!connection.agentDm ||
              connection.conversationId !== event.conversationId)
          )
            return
          if (!(await validate(connection))) return
          await im.deliver(event, connection.actorId, (authorized) => {
            if (authorized.type === "agent.run.updated") {
              if (connection.conversationId !== authorized.conversationId)
                return
              const { payload } = authorized
              const previous = connection.runSnapshots.get(payload.id)
              if (previous && payload.revision <= previous.revision) return
              const { output, ...metadata } = payload
              let frame: ImEvent = authorized
              if (
                payload.state === "running" &&
                previous &&
                output.startsWith(previous.output)
              ) {
                frame = {
                  ...authorized,
                  type: "agent.run.delta",
                  payload: {
                    ...metadata,
                    baseRevision: previous.revision,
                    delta: output.slice(previous.output.length),
                  },
                }
              }
              if (
                output.length > 32_000 &&
                (frame.type !== "agent.run.delta" ||
                  frame.payload.delta.length > 8_000)
              ) {
                frame = {
                  ...authorized,
                  type: "agent.run.refresh",
                  payload: { id: payload.id },
                }
                connection.runSnapshots.delete(payload.id)
              } else if (
                payload.state === "running" ||
                payload.state === "queued"
              ) {
                connection.runSnapshots.set(payload.id, {
                  revision: payload.revision,
                  output,
                })
                const oldest = connection.runSnapshots.keys().next().value
                if (connection.runSnapshots.size > 16 && oldest)
                  connection.runSnapshots.delete(oldest)
              } else {
                connection.runSnapshots.delete(payload.id)
              }
              emit(connection, { type: "event", event: frame })
              return
            }
            if (
              authorized.type === "member.revoked" &&
              connection.conversationId === authorized.conversationId
            ) {
              connection.revision++
              connection.conversationId = undefined
            }
            const timelineEvent =
              authorized.type === "message.created" ||
              authorized.type === "message.updated" ||
              authorized.type === "reaction.updated"
            const legacyControl = !connection.groupIm && !timelineEvent
            const frame: ImEvent =
              legacyControl ||
              (timelineEvent &&
                connection.conversationId !== authorized.conversationId)
                ? { ...authorized, type: "conversation.changed", payload: {} }
                : authorized
            emit(connection, { type: "event", event: frame })
          })
        }),
      )
    },
    revokeSession(sessionId: string) {
      for (const sockets of actors.values()) {
        for (const connection of sockets) {
          if (connection.sessionId === sessionId)
            close(connection, 4401, "Signed out")
        }
      }
    },
    stop() {
      for (const sockets of actors.values()) {
        for (const connection of sockets)
          close(connection, 1001, "Server shutting down")
      }
    },
  }
}

export type Realtime = ReturnType<typeof createRealtime>
