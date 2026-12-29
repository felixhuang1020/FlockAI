import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { openDatabase } from "@flockai/database"
import { createIm } from "@flockai/im"
import {
  meSchema,
  socketOutputSchema,
  type SocketOutput,
} from "@flockai/protocol"
import { websocket } from "@hono/bun"
import { SQL } from "bun"
import { createApp } from "../../apps/server/src/app"
import { readImConfig } from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const { db, close } = openDatabase(testDatabaseUrl())
const sql = new SQL(testDatabaseUrl())
const im = createIm(db)
const auth = createAuth(
  db,
  origin,
  "ms6-04-typing-integration-secret-not-for-production",
)
const limits = readImConfig({
  IM_WRITES_PER_MINUTE: "5000",
  IM_RECALL_WINDOW_HOURS: "72",
})
const realtime = createRealtime({
  auth,
  db,
  im,
  appOrigin: origin,
  limits,
})
const app = createApp(
  origin,
  async () => {},
  { auth, db },
  { im, realtime, limits },
)
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: app.fetch,
  websocket,
})

afterAll(async () => {
  realtime.stop()
  await server.stop(true)
  await Promise.all([close(), sql.close()])
})

type User = { cookie: string; actorId: string; name: string }

function request(method: string, path: string, cookie?: string, body?: object) {
  const headers = new Headers({ Origin: origin })
  if (cookie) headers.set("Cookie", cookie)
  if (body) headers.set("Content-Type", "application/json")
  return app.request(
    new Request(new URL(path, origin), {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
  )
}

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error("Expected value")
  return value
}

async function account(name: string): Promise<User> {
  const response = await auth.api.signUpEmail({
    body: {
      name,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Typing test password 123!",
    },
    asResponse: true,
  })
  expect(response.status).toBe(200)
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.includes("session_token="))
    ?.split(";")[0]
  if (!cookie) throw new Error("Missing cookie")
  const me = meSchema.parse(
    await (await request("GET", "/api/v1/me", cookie)).json(),
  )
  return { cookie, actorId: me.actor.id, name: me.user.name }
}

async function makeFriends(a: User, b: User) {
  await request("POST", "/api/v1/friendships", a.cookie, { actorId: b.actorId })
  const list = (await (
    await request("GET", "/api/v1/friendships", b.cookie)
  ).json()) as {
    items: { id: string; peer: { actorId: string }; status: string }[]
  }
  const pending = list.items.find(
    (item) => item.peer.actorId === a.actorId && item.status === "pending",
  )
  if (pending)
    await request("PATCH", `/api/v1/friendships/${pending.id}`, b.cookie, {
      status: "accepted",
    })
}

async function makeGroup(a: User, b: User, title: string) {
  const res = await request("POST", "/api/v1/conversations", a.cookie, {
    type: "group",
    title,
    peerActorIds: [b.actorId],
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

const BunWebSocket = WebSocket as typeof WebSocket & {
  new (url: string, options: Bun.WebSocketOptions): WebSocket
}

function connect(cookie: string) {
  const socket = new BunWebSocket(`ws://127.0.0.1:${server.port}/api/v1/ws`, {
    headers: { Origin: origin, Cookie: cookie },
  })
  const frames: SocketOutput[] = []
  socket.addEventListener("message", (event) => {
    frames.push(socketOutputSchema.parse(JSON.parse(String(event.data))))
  })
  async function waitFor(
    predicate: (frame: SocketOutput) => boolean,
    timeoutMs = 3_000,
  ) {
    const start = Date.now()
    for (;;) {
      const found = frames.find(predicate)
      if (found) return found
      if (Date.now() - start > timeoutMs)
        throw new Error("Expected WebSocket frame did not arrive")
      await Bun.sleep(10)
    }
  }
  function send(frame: object) {
    socket.send(JSON.stringify(frame))
  }
  async function subscribe(conversationId: string) {
    send({
      type: "subscribe",
      conversationId,
      requestId: crypto.randomUUID(),
    })
    await waitFor(
      (frame) =>
        frame.type === "subscribed" && frame.conversationId === conversationId,
    )
  }
  function typingFrames() {
    return frames.filter((frame) => frame.type === "typing")
  }
  return { socket, frames, waitFor, send, subscribe, typingFrames }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe("MS6-04 typing WebSocket authorization, subscription scoping and rate limit", () => {
  test("typing reaches only subscribed current members (never self), carries authoritative identity", async () => {
    const alice = await account("打字林晓")
    const bob = await account("打字陈默")
    const carol = await account("打字路人")
    await makeFriends(alice, bob)
    const gid = await makeGroup(alice, bob, "打字协作群")

    const a = connect(alice.cookie)
    const b = connect(bob.cookie)
    const c = connect(carol.cookie)
    try {
      await Promise.all([
        a.waitFor((f) => f.type === "ready"),
        b.waitFor((f) => f.type === "ready"),
        c.waitFor((f) => f.type === "ready"),
      ])
      await Promise.all([a.subscribe(gid), b.subscribe(gid)])
      c.send({
        type: "subscribe",
        conversationId: gid,
        requestId: crypto.randomUUID(),
      })
      await c.waitFor(
        (f) => f.type === "error" && f.code === "CONVERSATION_NOT_FOUND",
      )
      expect(c.frames.some((f) => f.type === "subscribed")).toBe(false)

      a.send({ type: "typing", conversationId: gid, isTyping: true })
      const received = must(
        (await b.waitFor((f) => f.type === "typing")) as Extract<
          SocketOutput,
          { type: "typing" }
        >,
      )
      expect(received.actorId).toBe(alice.actorId)
      expect(received.name).toBe("打字林晓")
      expect(received.isTyping).toBe(true)
      expect(received.conversationId).toBe(gid)

      await sleep(150)
      expect(a.typingFrames().length).toBe(0)
      expect(c.typingFrames().length).toBe(0)
    } finally {
      a.socket.close()
      b.socket.close()
      c.socket.close()
      await sleep(50)
    }
  })

  test("forged actorId, wrong subscription target and non-member spoofing are blocked; member removal blocks typing", async () => {
    const alice = await account("防伪林")
    const bob = await account("防伪陈")
    const carol = await account("防伪外")
    await makeFriends(alice, bob)
    const gid = await makeGroup(alice, bob, "防伪群")

    const directRes = await request(
      "POST",
      "/api/v1/conversations",
      alice.cookie,
      {
        peerActorId: carol.actorId,
      },
    )
    const directId = ((await directRes.json()) as { id: string }).id

    const a = connect(alice.cookie)
    const b = connect(bob.cookie)
    const c = connect(carol.cookie)
    try {
      await Promise.all([
        a.waitFor((f) => f.type === "ready"),
        b.waitFor((f) => f.type === "ready"),
        c.waitFor((f) => f.type === "ready"),
      ])
      await a.subscribe(gid)
      await b.subscribe(gid)
      await c.subscribe(directId)

      // Non-member Carol sends typing to gid while subscribed only to directId -> ignored.
      c.send({ type: "typing", conversationId: gid, isTyping: true })
      // Alice subscribed to gid sends typing for directId (not subscribed on socket) -> ignored by Carol.
      a.send({ type: "typing", conversationId: directId, isTyping: true })
      // Forged actorId in strict frame -> rejected with INVALID_FRAME and not broadcast.
      a.send({
        type: "typing",
        conversationId: gid,
        isTyping: true,
        actorId: bob.actorId,
      })
      await a.waitFor((f) => f.type === "error" && f.code === "INVALID_FRAME")
      await sleep(250)
      expect(b.typingFrames().length).toBe(0)
      expect(c.typingFrames().length).toBe(0)
      expect(a.typingFrames().length).toBe(0)

      // Remove Bob from group; flush outbox, then Bob's socket typing must not reach Alice.
      const rm = await request(
        "DELETE",
        `/api/v1/conversations/${gid}/members/${bob.actorId}`,
        alice.cookie,
      )
      expect(rm.status).toBe(200)
      await im.flushOutbox(realtime.publish)
      await sleep(150)
      b.frames.length = 0
      a.frames.length = 0
      b.send({ type: "typing", conversationId: gid, isTyping: true })
      await sleep(250)
      expect(a.typingFrames().length).toBe(0)
    } finally {
      a.socket.close()
      b.socket.close()
      c.socket.close()
      await sleep(50)
    }
  })

  test("typing burst is rate-limited per connection without closing socket; ping and peer typing still work", async () => {
    const alice = await account("限流林")
    const bob = await account("限流陈")
    await makeFriends(alice, bob)
    const gid = await makeGroup(alice, bob, "限流群")

    const a = connect(alice.cookie)
    const b = connect(bob.cookie)
    try {
      await Promise.all([
        a.waitFor((f) => f.type === "ready"),
        b.waitFor((f) => f.type === "ready"),
      ])
      await Promise.all([a.subscribe(gid), b.subscribe(gid)])
      b.frames.length = 0

      for (let i = 0; i < 40; i++) {
        a.send({ type: "typing", conversationId: gid, isTyping: i % 2 === 0 })
      }
      await sleep(900)
      const count = b.typingFrames().length
      expect(count).toBeGreaterThanOrEqual(1)
      expect(count).toBeLessThanOrEqual(10)
      expect(a.socket.readyState).toBe(WebSocket.OPEN)

      a.send({ type: "ping" })
      await a.waitFor((f) => f.type === "pong")

      b.send({ type: "typing", conversationId: gid, isTyping: true })
      await a.waitFor((f) => f.type === "typing")
    } finally {
      a.socket.close()
      b.socket.close()
      await sleep(50)
    }
  })
})
