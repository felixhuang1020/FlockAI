import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { openDatabase } from "@flockai/database"
import { createIm } from "@flockai/im"
import {
  meSchema,
  type SocketOutput,
  socketOutputSchema,
} from "@flockai/protocol"
import { websocket } from "@hono/bun"
import { SQL } from "bun"
import { createApp } from "../../apps/server/src/app"
import { readImConfig } from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const url = testDatabaseUrl()
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const auth = createAuth(
  db,
  origin,
  "m2-isolated-integration-only-not-for-production",
)
const im = createIm(db)
const limits = readImConfig({
  IM_PAGE_SIZE: "3",
  IM_WRITES_PER_MINUTE: "50",
  IM_SOCKETS_PER_ACTOR: "2",
})
const realtime = createRealtime({ auth, db, im, appOrigin: origin, limits })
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
const conversations = "/api/v1/conversations"

afterAll(async () => {
  realtime.stop()
  await server.stop(true)
  await Promise.all([close(), sql.close()])
})

function request(
  path: string,
  cookie?: string,
  body?: object,
  requestOrigin = origin,
) {
  const headers = new Headers({ Origin: requestOrigin })
  if (cookie) headers.set("Cookie", cookie)
  if (body) headers.set("Content-Type", "application/json")
  return app.request(
    new Request(new URL(path, origin), {
      method: body ? "POST" : "GET",
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
  )
}

async function account(name: string) {
  const response = await auth.api.signUpEmail({
    body: {
      name,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Isolated browser password!",
    },
    asResponse: true,
  })
  expect(response.status).toBe(200)
  const signed = response.headers
    .getSetCookie()
    .find((value) => value.includes("session_token="))
    ?.split(";")[0]
  if (!signed) throw new Error("Missing authentication cookie")
  const me = meSchema.parse(await (await request("/api/v1/me", signed)).json())
  return { cookie: signed, actorId: me.actor.id, userId: me.user.id }
}

async function direct(
  a: Awaited<ReturnType<typeof account>>,
  b: Awaited<ReturnType<typeof account>>,
) {
  const response = await request(conversations, a.cookie, {
    peerActorId: b.actorId,
  })
  expect(response.status).toBe(200)
  return (await response.json()) as { id: string }
}

function messagePath(id: string) {
  return `${conversations}/${id}/messages`
}

// Playwright's DOM declarations hide Bun's header-aware constructor in this test project.
const BunWebSocket = WebSocket as typeof WebSocket & {
  new (url: string, options: Bun.WebSocketOptions): WebSocket
}

function connect(cookie?: string, requestOrigin = origin) {
  const socket = new BunWebSocket(`ws://127.0.0.1:${server.port}/api/v1/ws`, {
    headers: { Origin: requestOrigin, ...(cookie ? { Cookie: cookie } : {}) },
  })
  const frames: SocketOutput[] = []
  socket.addEventListener("message", (event) => {
    frames.push(socketOutputSchema.parse(JSON.parse(event.data)))
  })
  async function waitFor(predicate: (frame: SocketOutput) => boolean) {
    for (let i = 0; i < 150; i++) {
      const frame = frames.find(predicate)
      if (frame) return frame
      await Bun.sleep(10)
    }
    throw new Error("Expected WebSocket frame did not arrive")
  }
  return { socket, frames, waitFor }
}

describe("M2 direct conversations", () => {
  test("creates one canonical conversation for concurrent requests and scopes lists", async () => {
    const [a, b, outsider] = await Promise.all([
      account("Morgan"),
      account("Lee"),
      account("Third"),
    ])
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        index % 2 ? direct(a, b) : direct(b, a),
      ),
    )
    expect(new Set(results.map(({ id }) => id)).size).toBe(1)
    const actor = (await (await request(conversations, b.cookie)).json())
      .items[0].peer
    expect(actor).toEqual({ actorId: a.actorId, name: "Morgan" })
    expect(
      await (await request(conversations, outsider.cookie)).json(),
    ).toEqual({ items: [], nextCursor: null })
    expect(
      (await request(conversations, a.cookie, { peerActorId: a.actorId }))
        .status,
    ).toBe(400)
    expect(
      (
        await request(conversations, a.cookie, {
          peerActorId: crypto.randomUUID(),
        })
      ).status,
    ).toBe(404)
    expect(
      (
        await request(
          conversations,
          a.cookie,
          { peerActorId: b.actorId },
          "https://untrusted.example",
        )
      ).status,
    ).toBe(403)
  })

  test("persists concurrent messages once, orders pages, and rejects unauthorized writes", async () => {
    const [a, b, outsider] = await Promise.all([
      account("Sender"),
      account("Recipient"),
      account("Third"),
    ])
    const { id } = await direct(a, b)
    const path = messagePath(id)
    const input = {
      clientMessageId: crypto.randomUUID(),
      text: "one durable message",
    }
    const retries = await Promise.all(
      Array.from({ length: 6 }, () => request(path, a.cookie, input)),
    )
    for (const response of retries) expect(response.status).toBe(200)
    const originals = await Promise.all(
      retries.map((response) => response.json()),
    )
    expect(new Set(originals.map((message) => message.id)).size).toBe(1)
    expect(originals[0].seq).toBe("1")
    expect(
      (await request(path, a.cookie, { ...input, text: "changed" })).status,
    ).toBe(409)

    const writes = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        request(path, index % 2 ? a.cookie : b.cookie, {
          clientMessageId: crypto.randomUUID(),
          text: `concurrent ${index}`,
        }),
      ),
    )
    for (const response of writes) expect(response.status).toBe(200)
    const newest = await (await request(path, a.cookie)).json()
    const older = await (await request(`${path}?beforeSeq=7`, a.cookie)).json()
    const forward = await (
      await request(`${path}?afterSeq=2&limit=3`, b.cookie)
    ).json()
    expect(newest.items.map((message: { seq: string }) => message.seq)).toEqual(
      ["7", "8", "9"],
    )
    expect(older.items.map((message: { seq: string }) => message.seq)).toEqual([
      "4",
      "5",
      "6",
    ])
    expect(
      forward.items.map((message: { seq: string }) => message.seq),
    ).toEqual(["3", "4", "5"])
    expect(forward.hasMore).toBe(true)
    expect(
      (await request(`${path}?afterSeq=2&beforeSeq=7`, a.cookie)).status,
    ).toBe(400)
    expect((await request(path)).status).toBe(401)
    expect((await request(path, outsider.cookie)).status).toBe(404)
    expect((await request(path, outsider.cookie, input)).status).toBe(404)
    expect(
      (await request(path, a.cookie, { ...input, senderActorId: b.actorId }))
        .status,
    ).toBe(400)

    const [persisted] =
      await sql`select count(*)::int as count from flockai.outbox_events
      where conversation_id = ${id} and type = 'message.created'`
    expect(persisted?.count).toBe(9)
  })

  test("rolls back message and sequence when the outbox write fails", async () => {
    const [a, b] = await Promise.all([account("Rollback"), account("Listener")])
    const { id } = await direct(a, b)
    // The identifier and literal derive from a fresh DB-issued UUID. Only this
    // test conversation is denied, so other tests may keep using the database.
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("Invalid fixture UUID")
    const constraint = `reject_outbox_${id.replaceAll("-", "")}`
    await sql.unsafe(
      `alter table flockai.outbox_events add constraint ${constraint} check (type <> 'message.created' or conversation_id <> '${id}'::uuid) not valid`,
    )
    const input = {
      clientMessageId: crypto.randomUUID(),
      text: "will roll back",
    }
    try {
      const failed = await request(messagePath(id), a.cookie, input)
      expect(failed.status).toBe(500)
      expect(await (await request(messagePath(id), a.cookie)).json()).toEqual({
        items: [],
        hasMore: false,
      })
      const [outbox] =
        await sql`select count(*)::int as count from flockai.outbox_events
        where conversation_id = ${id} and type = 'message.created'`
      expect(outbox?.count).toBe(0)
    } finally {
      await sql.unsafe(
        `alter table flockai.outbox_events drop constraint ${constraint}`,
      )
    }
    const retried = await request(messagePath(id), a.cookie, input)
    expect(retried.status).toBe(200)
    expect((await retried.json()).seq).toBe("1")
  })

  test("round-trips a bigint beyond JavaScript's safe integer range", async () => {
    const [a, b] = await Promise.all([account("Big"), account("Sequence")])
    const { id } = await direct(a, b)
    await sql`update flockai.conversations set last_seq = 9007199254740992 where id = ${id}`
    const path = messagePath(id)
    const write = await request(path, a.cookie, {
      clientMessageId: crypto.randomUUID(),
      text: "precise",
    })
    expect(write.status).toBe(200)
    expect((await write.json()).seq).toBe("9007199254740993")
    const page = await (
      await request(`${path}?afterSeq=9007199254740992`, b.cookie)
    ).json()
    expect(page.items[0].seq).toBe("9007199254740993")
  })

  test("only authorized live subscriptions receive message contents and logout revokes the socket", async () => {
    const [a, b, outsider] = await Promise.all([
      account("Live"),
      account("Listener"),
      account("Third"),
    ])
    const { id } = await direct(a, b)
    const client = connect(b.cookie)
    const foreign = connect(outsider.cookie)
    try {
      await client.waitFor((frame) => frame.type === "ready")
      await foreign.waitFor((frame) => frame.type === "ready")

      for (const connection of [client, foreign]) {
        connection.socket.send(
          JSON.stringify({
            type: "subscribe",
            conversationId: id,
            requestId: crypto.randomUUID(),
          }),
        )
      }
      await client.waitFor((frame) => frame.type === "subscribed")
      await foreign.waitFor(
        (frame) =>
          frame.type === "error" && frame.code === "CONVERSATION_NOT_FOUND",
      )
      client.socket.send(JSON.stringify({ type: "ping" }))
      await client.waitFor((frame) => frame.type === "pong")
      client.socket.send(
        JSON.stringify({ type: "message.send", text: "no WS writes" }),
      )
      await client.waitFor(
        (frame) => frame.type === "error" && frame.code === "INVALID_FRAME",
      )

      const path = messagePath(id)
      const sent = await request(path, a.cookie, {
        clientMessageId: crypto.randomUUID(),
        text: "for one listener",
      })
      expect(sent.status).toBe(200)
      await im.flushOutbox(realtime.publish)
      const event = await client.waitFor(
        (frame) =>
          frame.type === "event" &&
          frame.event.type === "message.created" &&
          frame.event.conversationId === id,
      )
      expect(event).toMatchObject({
        event: {
          payload: { parts: [{ type: "text", text: "for one listener" }] },
        },
      })
      expect(
        foreign.frames.some(
          (frame) =>
            frame.type === "event" && frame.event.conversationId === id,
        ),
      ).toBe(false)

      const closed = new Promise<number>((resolve) =>
        client.socket.addEventListener(
          "close",
          (event) => resolve(event.code),
          { once: true },
        ),
      )
      const logout = await request("/api/auth/sign-out", b.cookie, {})
      expect(logout.status).toBe(200)
      expect(await closed).toBe(4401)
    } finally {
      client.socket.close()
      foreign.socket.close()
    }
  })

  test("rejects WebSocket handshakes without a session or from another Origin", async () => {
    const valid = await account("Socket")
    for (const candidate of [
      connect(undefined),
      connect(valid.cookie, "https://untrusted.example"),
    ]) {
      try {
        await new Promise<void>((resolve, reject) => {
          candidate.socket.addEventListener("error", () => resolve(), {
            once: true,
          })
          candidate.socket.addEventListener(
            "open",
            () => reject(new Error("Unexpected upgrade")),
            { once: true },
          )
        })
        expect(candidate.frames).toEqual([])
      } finally {
        candidate.socket.close()
      }
    }
  })

  test("keeps an event pending after failed delivery and replays the same event ID", async () => {
    const [a, b] = await Promise.all([account("Recovery"), account("Listener")])
    const { id } = await direct(a, b)
    const sent = await request(messagePath(id), a.cookie, {
      clientMessageId: crypto.randomUUID(),
      text: "repeat event",
    })
    expect(sent.status).toBe(200)
    let failedId: string | undefined
    await expect(
      im.flushOutbox(async (event) => {
        if (event.conversationId === id && event.type === "message.created") {
          failedId = event.eventId
          throw new Error("Delivery interrupted")
        }
      }),
    ).rejects.toThrow("Delivery interrupted")
    if (!failedId) throw new Error("No undelivered event was observed")

    const replayed: string[] = []
    await createIm(db).flushOutbox(async (event) => {
      replayed.push(event.eventId)
    })
    expect(replayed).toContain(failedId)
    await im.flushOutbox(async (event) => {
      expect(event.eventId).not.toBe(failedId)
    })
  })
})

const friendPath = "/api/v1/friendships"
type Account = Awaited<ReturnType<typeof account>>

function write(path: string, person: Account, body?: object, method = "POST") {
  const headers = new Headers({ Origin: origin, Cookie: person.cookie })
  if (body) headers.set("Content-Type", "application/json")
  return app.request(
    new Request(new URL(path, origin), {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
  )
}

async function pairFriends(a: Account, b: Account) {
  expect((await write(friendPath, a, { actorId: b.actorId })).status).toBe(200)
  const { items } = await (await request(friendPath, b.cookie)).json()
  const invitation = items.find(
    (item: { peer: { actorId: string } }) => item.peer.actorId === a.actorId,
  )
  expect(invitation?.status).toBe("pending")
  expect(
    (
      await write(
        `${friendPath}/${invitation.id}`,
        b,
        { status: "accepted" },
        "PATCH",
      )
    ).status,
  ).toBe(200)
}

async function group(owner: Account, peers: Account[] = []) {
  const response = await write(conversations, owner, {
    type: "group",
    title: "M3 fixture",
    peerActorIds: peers.map((peer) => peer.actorId),
  })
  expect(response.status).toBe(201)
  return (await response.json()).id as string
}

async function postText(
  id: string,
  person: Account,
  text: string,
  replyToMessageId?: string,
) {
  const response = await write(messagePath(id), person, {
    clientMessageId: crypto.randomUUID(),
    text,
    replyToMessageId,
  })
  expect(response.status).toBe(200)
  return await response.json()
}

describe("M3 contacts and groups", () => {
  test("contact search is private and reciprocal friend requests converge", async () => {
    const [a, b, c] = await Promise.all([
      account("Search AAA"),
      account("Search BBB"),
      account("Outsider"),
    ])
    const search = await request(`/api/v1/users?query=${b.actorId}`, a.cookie)
    expect(await search.json()).toEqual({
      items: [{ actorId: b.actorId, name: "Search BBB" }],
    })
    expect((await request("/api/v1/users?query=Search")).status).toBe(401)
    const attempts = await Promise.all([
      write(friendPath, a, { actorId: b.actorId }),
      write(friendPath, b, { actorId: a.actorId }),
    ])
    expect(attempts.map((response) => response.status)).toEqual([200, 200])
    const first = await (await request(friendPath, a.cookie)).json()
    const second = await (await request(friendPath, b.cookie)).json()
    expect(first.items).toHaveLength(1)
    expect(second.items[0].id).toBe(first.items[0].id)
    const requester = first.items[0].requestedBy === a.actorId ? a : b
    const recipient = requester === a ? b : a
    const path = `${friendPath}/${first.items[0].id}`
    expect((await write(path, c, { status: "accepted" }, "PATCH")).status).toBe(
      404,
    )
    expect(
      (await write(path, requester, { status: "accepted" }, "PATCH")).status,
    ).toBe(404)
    expect(
      (await write(path, recipient, { status: "rejected" }, "PATCH")).status,
    ).toBe(200)
    expect(
      (await write(friendPath, requester, { actorId: recipient.actorId }))
        .status,
    ).toBe(200)
    expect(
      (await write(path, recipient, { status: "accepted" }, "PATCH")).status,
    ).toBe(200)
    expect((await (await request(friendPath, c.cookie)).json()).items).toEqual(
      [],
    )
  })

  test("enforces group roles, join boundaries, and realtime removal even for pending messages", async () => {
    const [a, b, c, d] = await Promise.all([
      account("Owner"),
      account("Admin"),
      account("Late"),
      account("Outside"),
    ])
    await pairFriends(a, b)
    await pairFriends(b, c)
    const id = await group(a, [b])
    const member = (person: Account) =>
      `${conversations}/${id}/members/${person.actorId}`
    const invite = `${conversations}/${id}/members`
    await postText(id, a, "only original members can read")
    expect((await write(invite, b, { actorId: c.actorId })).status).toBe(403)
    expect((await write(member(b), b, { role: "admin" }, "PATCH")).status).toBe(
      403,
    )
    expect((await write(member(b), a, { role: "admin" }, "PATCH")).status).toBe(
      200,
    )
    expect((await write(member(a), b, undefined, "DELETE")).status).toBe(403)
    expect((await write(invite, a, { actorId: d.actorId })).status).toBe(403)
    expect((await write(invite, b, { actorId: c.actorId })).status).toBe(200)
    expect(
      await (await request(messagePath(id), c.cookie)).json(),
    ).toMatchObject({ items: [], visibleAfterSeq: "1", membershipVersion: 1 })

    const client = connect(c.cookie)
    try {
      await client.waitFor((frame) => frame.type === "ready")
      client.socket.send(
        JSON.stringify({ type: "hello", capabilities: ["group-im"] }),
      )
      client.socket.send(
        JSON.stringify({
          type: "subscribe",
          conversationId: id,
          requestId: crypto.randomUUID(),
        }),
      )
      await client.waitFor((frame) => frame.type === "subscribed")
      const delivered = await postText(id, b, "new group message")
      await im.flushOutbox(realtime.publish)
      const receipt = await client.waitFor(
        (frame) =>
          frame.type === "event" &&
          frame.event.type === "message.created" &&
          frame.event.conversationId === id,
      )
      expect(receipt).toMatchObject({
        event: { payload: { id: delivered.id } },
      })
      expect(
        client.frames.filter(
          (frame) =>
            frame.type === "event" &&
            frame.event.type === "message.created" &&
            frame.event.conversationId === id,
        ),
      ).toHaveLength(1)

      const pending = await postText(id, b, "pending at removal")
      expect((await write(member(c), b, undefined, "DELETE")).status).toBe(200)
      await im.flushOutbox(realtime.publish)
      await client.waitFor(
        (frame) =>
          frame.type === "event" && frame.event.type === "member.revoked",
      )
      expect(
        client.frames.some(
          (frame) =>
            frame.type === "event" &&
            frame.event.type === "message.created" &&
            frame.event.payload.id === pending.id,
        ),
      ).toBe(false)
      expect((await request(messagePath(id), c.cookie)).status).toBe(404)
      expect(
        (
          await write(messagePath(id), c, {
            clientMessageId: crypto.randomUUID(),
            text: "cannot send",
          })
        ).status,
      ).toBe(404)
      const retryId = crypto.randomUUID()
      client.socket.send(
        JSON.stringify({
          type: "subscribe",
          conversationId: id,
          requestId: retryId,
        }),
      )
      await client.waitFor(
        (frame) => frame.type === "error" && frame.requestId === retryId,
      )
      expect((await write(invite, b, { actorId: c.actorId })).status).toBe(200)
      expect(
        await (await request(`${messagePath(id)}?afterSeq=0`, c.cookie)).json(),
      ).toMatchObject({ items: [], visibleAfterSeq: "3", membershipVersion: 2 })
    } finally {
      client.socket.close()
    }
  })

  test("read cursors move forward over visible messages and unread counts exclude the viewer's writes", async () => {
    const [a, b] = await Promise.all([account("Reader A"), account("Reader B")])
    const { id } = await direct(a, b)
    const another = await group(a)
    await postText(id, a, "first")
    await postText(id, b, "second")
    await postText(id, a, "third")
    const path = `${conversations}/${id}/read`
    const listed = (await (await request(conversations, b.cookie)).json()).items
    expect(listed[0]).toMatchObject({ id, unreadCount: 2 })
    const legacy = await (
      await request(`${conversations}?limit=1`, a.cookie)
    ).json()
    expect(legacy.items[0].id).toBe(id)
    expect(legacy.nextCursor).toBeNull()
    const head = await (
      await request(`${conversations}?scope=all&limit=1`, a.cookie)
    ).json()
    const next = await (
      await request(
        `${conversations}?scope=all&cursor=${encodeURIComponent(head.nextCursor)}`,
        a.cookie,
      )
    ).json()
    expect(next.items[0].id).toBe(another)
    expect(await (await write(path, b, { seq: "3" })).json()).toEqual({
      lastReadSeq: "3",
    })
    expect(await (await write(path, b, { seq: "1" })).json()).toEqual({
      lastReadSeq: "3",
    })
    expect((await write(path, b, { seq: "999" })).status).toBe(400)
    const detail = await (
      await request(`${conversations}/${id}`, a.cookie)
    ).json()
    expect(
      detail.members.find(
        (member: { actorId: string }) => member.actorId === b.actorId,
      ).lastReadSeq,
    ).toBe("3")
    expect(
      (await (await request(conversations, b.cookie)).json()).items[0]
        .unreadCount,
    ).toBe(0)
  })

  test("validates reply targets and redacts quoted history for a later member over HTTP and WS", async () => {
    const [a, b] = await Promise.all([account("Quoter"), account("Late")])
    await pairFriends(a, b)
    const id = await group(a)
    const original = await postText(id, a, "private earlier excerpt")
    expect(
      (await write(`${conversations}/${id}/members`, a, { actorId: b.actorId }))
        .status,
    ).toBe(200)
    const client = connect(b.cookie)
    try {
      await client.waitFor((frame) => frame.type === "ready")
      client.socket.send(
        JSON.stringify({ type: "hello", capabilities: ["group-im"] }),
      )
      client.socket.send(
        JSON.stringify({
          type: "subscribe",
          conversationId: id,
          requestId: crypto.randomUUID(),
        }),
      )
      await client.waitFor((frame) => frame.type === "subscribed")
      const reply = await postText(id, a, "visible reply", original.id)
      expect(reply.reply).toEqual({
        visible: true,
        id: original.id,
        excerpt: "private earlier excerpt",
      })
      expect(
        (
          await write(messagePath(id), b, {
            clientMessageId: crypto.randomUUID(),
            text: "blocked",
            replyToMessageId: original.id,
          })
        ).status,
      ).toBe(400)
      expect(
        (await write(`${conversations}/${id}/read`, b, { seq: "1" })).status,
      ).toBe(400)
      const { id: other } = await direct(a, b)
      expect(
        (
          await write(messagePath(other), a, {
            clientMessageId: crypto.randomUUID(),
            text: "foreign",
            replyToMessageId: original.id,
          })
        ).status,
      ).toBe(400)
      expect(
        await (await request(messagePath(id), b.cookie)).json(),
      ).toMatchObject({ items: [{ id: reply.id, reply: { visible: false } }] })
      await im.flushOutbox(realtime.publish)
      const notification = await client.waitFor(
        (frame) =>
          frame.type === "event" &&
          frame.event.type === "message.created" &&
          frame.event.payload.id === reply.id,
      )
      expect(notification).toMatchObject({
        event: { payload: { reply: { visible: false } } },
      })
      expect(JSON.stringify(client.frames)).not.toContain(
        "private earlier excerpt",
      )
    } finally {
      client.socket.close()
    }
  })
})
