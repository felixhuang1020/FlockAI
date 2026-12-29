import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { openDatabase } from "@flockai/database"
import {
  createAttachmentService,
  createIm,
  createS3AttachmentStorage,
} from "@flockai/im"
import { meSchema } from "@flockai/protocol"
import { websocket } from "@hono/bun"
import { SQL } from "bun"
import { createApp } from "../../apps/server/src/app"
import {
  readAttachmentLimits,
  readImConfig,
} from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { testDatabaseUrl } from "../test-database"
import { testS3Credentials, testS3Endpoint } from "../test-storage"

const origin = "http://127.0.0.1:3300"
const url = testDatabaseUrl()
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const auth = createAuth(
  db,
  origin,
  "m75-basics-integration-secret-never-for-production",
)
const im = createIm(db)
const limits = readImConfig({
  IM_WRITES_PER_MINUTE: "2000",
  IM_RECALL_WINDOW_HOURS: "72",
})
const attachmentLimits = readAttachmentLimits({})
const s3Endpoint = testS3Endpoint()
const storage = createS3AttachmentStorage({
  endpoint: s3Endpoint,
  publicEndpoint: s3Endpoint,
  bucket: `flockai-m75-test-${crypto.randomUUID().slice(0, 6)}`,
  accessKeyId: testS3Credentials.accessKeyId,
  secretAccessKey: testS3Credentials.secretAccessKey,
  region: "us-east-1",
  appOrigin: origin,
})
await storage.ensureBucket()
const attachmentService = createAttachmentService(db, storage, {
  maxBytes: attachmentLimits.maxBytes,
  uploadUrlTtlSeconds: 300,
  downloadUrlTtlSeconds: 60,
})
const realtime = createRealtime({ auth, db, im, appOrigin: origin, limits })
const app = createApp(
  origin,
  async () => {},
  { auth, db },
  {
    im,
    realtime,
    limits,
    attachments: { service: attachmentService, limits: attachmentLimits },
  },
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

const pngBytes = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)
const conversations = "/api/v1/conversations"

type User = { cookie: string; actorId: string; userId: string }

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null)
    throw new Error("Expected value to be present")
  return value
}

const BunWebSocket = WebSocket as typeof WebSocket & {
  new (url: string, options: Bun.WebSocketOptions): WebSocket
}

function call(
  method: string,
  path: string,
  cookie?: string,
  body?: object,
  reqOrigin: string | null = origin,
) {
  const headers = new Headers()
  if (reqOrigin !== null) headers.set("Origin", reqOrigin)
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

async function account(name: string): Promise<User> {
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
  if (!signed) throw new Error("Missing session cookie")
  const me = meSchema.parse(
    await (await call("GET", "/api/v1/me", signed)).json(),
  )
  return { cookie: signed, actorId: me.actor.id, userId: me.user.id }
}

async function makeFriends(a: User, b: User) {
  await call("POST", "/api/v1/friendships", a.cookie, { actorId: b.actorId })
  const list = (await (
    await call("GET", "/api/v1/friendships", b.cookie)
  ).json()) as {
    items: { id: string; peer: { actorId: string }; status: string }[]
  }
  const pending = list.items.find(
    (i) => i.peer.actorId === a.actorId && i.status === "pending",
  )
  if (pending)
    await call("PATCH", `/api/v1/friendships/${pending.id}`, b.cookie, {
      status: "accepted",
    })
}

async function direct(a: User, b: User) {
  const res = await call("POST", conversations, a.cookie, {
    peerActorId: b.actorId,
  })
  expect(res.status).toBe(200)
  return ((await res.json()) as { id: string }).id
}

async function send(
  user: User,
  conversationId: string,
  text: string,
  attachmentIds?: string[],
) {
  const res = await call(
    "POST",
    `${conversations}/${conversationId}/messages`,
    user.cookie,
    {
      clientMessageId: crypto.randomUUID(),
      text,
      ...(attachmentIds ? { attachmentIds } : {}),
    },
  )
  expect(res.status).toBe(200)
  return (await res.json()) as {
    id: string
    seq: string
    status: string
    attachments?: { id: string }[]
  }
}

async function uploadFile(
  user: User,
  bytes: Uint8Array,
  mime: "image/png" | "text/plain",
  fileName: string,
  purpose?: "avatar",
) {
  const reserve = await call(
    "POST",
    "/api/v1/attachments/upload",
    user.cookie,
    {
      fileName,
      contentType: mime,
      sizeBytes: bytes.length,
      ...(purpose ? { purpose } : {}),
    },
  )
  expect(reserve.status).toBe(201)
  const { id, uploadUrl } = (await reserve.json()) as {
    id: string
    uploadUrl: string
  }
  const put = await fetch(uploadUrl, {
    method: "PUT",
    body: new Uint8Array(bytes),
  })
  expect(put.status).toBe(200)
  const done = await call(
    "POST",
    `/api/v1/attachments/${id}/complete`,
    user.cookie,
    {},
  )
  expect(done.status).toBe(200)
  return (await done.json()) as { id: string }
}

function download(id: string, cookie?: string) {
  return call("GET", `/api/v1/attachments/${id}/download`, cookie)
}

describe("M7.5 chat fundamentals", () => {
  test("last message preview, per-member preferences, pinned order and archive filters", async () => {
    const [a, b, c] = await Promise.all([
      account("PrefA"),
      account("PrefB"),
      account("PrefC"),
    ])
    const ab = await direct(a, b)
    const ac = await direct(a, c)
    await send(a, ab, "第一条摘要")

    let list = (await (
      await call("GET", `${conversations}?scope=all&offset=0`, a.cookie)
    ).json()) as {
      items: {
        id: string
        lastMessage?: { preview: string; kind: string }
        pinned?: boolean
        nextOffset?: number
      }[]
    }
    expect(must(list.items.find((i) => i.id === ab)).lastMessage?.preview).toBe(
      "第一条摘要",
    )

    const att = await uploadFile(a, pngBytes, "image/png", "pic.png")
    await send(a, ab, "", [att.id])
    list = (await (
      await call("GET", `${conversations}?scope=all&offset=0`, a.cookie)
    ).json()) as typeof list
    expect(must(list.items[0]).id).toBe(ab)
    expect(must(list.items[0]).lastMessage?.kind).toBe("image")

    await send(a, ac, "让 AC 排在最前")
    const pin = await call(
      "PATCH",
      `${conversations}/${ab}/preferences`,
      a.cookie,
      { pinned: true, muted: true },
    )
    expect(pin.status).toBe(200)
    expect(
      (await pin.json()) as { pinned: boolean; muted: boolean },
    ).toMatchObject({ pinned: true, muted: true })
    list = (await (
      await call("GET", `${conversations}?scope=all&offset=0`, a.cookie)
    ).json()) as typeof list
    expect(must(list.items[0]).id).toBe(ab)
    expect(list.items[0]?.pinned).toBe(true)

    // Preferences are isolated per member.
    const bList = (await (
      await call("GET", `${conversations}?scope=all`, b.cookie)
    ).json()) as { items: { id: string; pinned?: boolean }[] }
    expect(bList.items.find((i) => i.id === ab)?.pinned).toBe(false)

    // Archive hides from main list and shows in archived=1.
    await call("PATCH", `${conversations}/${ac}/preferences`, a.cookie, {
      archived: true,
    })
    const mainList = (await (
      await call("GET", `${conversations}?scope=all`, a.cookie)
    ).json()) as { items: { id: string }[] }
    expect(mainList.items.some((i) => i.id === ac)).toBe(false)
    const archList = (await (
      await call("GET", `${conversations}?scope=all&archived=1`, a.cookie)
    ).json()) as { items: { id: string }[] }
    expect(archList.items.map((i) => i.id)).toEqual([ac])

    // Mark unread sets flag and markRead clears it without moving read cursor backward.
    await call("PATCH", `${conversations}/${ab}/preferences`, a.cookie, {
      markedUnread: true,
    })
    const abDetail = await (
      await call("GET", `${conversations}/${ab}`, a.cookie)
    ).json()
    expect(abDetail.conversation.markedUnread).toBe(true)
    const histForSeq = await (
      await call("GET", `${conversations}/${ab}/messages`, a.cookie)
    ).json()
    const lastSeq = must(histForSeq.items.at(-1)).seq as string
    await call("POST", `${conversations}/${ab}/read`, a.cookie, {
      seq: lastSeq,
    })
    const afterRead = await (
      await call("GET", `${conversations}/${ab}`, a.cookie)
    ).json()
    expect(afterRead.conversation.markedUnread).toBe(false)
  })

  test("reactions aggregate, deliver personalized WS events and respect recall/membership", async () => {
    const [a, b, outsider] = await Promise.all([
      account("ReactA"),
      account("ReactB"),
      account("ReactOut"),
    ])
    const ab = await direct(a, b)
    const msg = await send(a, ab, "给个回应")

    const badEmoji = await call(
      "PUT",
      `${conversations}/${ab}/messages/${msg.id}/reactions`,
      a.cookie,
      { emoji: "not-emoji", active: true },
    )
    expect(badEmoji.status).toBe(400)

    const openSock = (user: User) => {
      const socket = new BunWebSocket(
        `ws://127.0.0.1:${server.port}/api/v1/ws`,
        { headers: { Origin: origin, Cookie: user.cookie } },
      )
      const received: Record<string, unknown>[] = []
      socket.addEventListener("message", (e) =>
        received.push(JSON.parse(String(e.data)) as Record<string, unknown>),
      )
      return { socket, received }
    }
    const sA = openSock(a)
    const sB = openSock(b)
    try {
      await Bun.sleep(80)
      for (const sock of [sA, sB]) {
        sock.socket.send(
          JSON.stringify({
            type: "subscribe",
            conversationId: ab,
            requestId: crypto.randomUUID(),
          }),
        )
      }
      await Bun.sleep(120)

      const r1 = await call(
        "PUT",
        `${conversations}/${ab}/messages/${msg.id}/reactions`,
        a.cookie,
        { emoji: "👍", active: true },
      )
      expect(r1.status).toBe(200)
      await call(
        "PUT",
        `${conversations}/${ab}/messages/${msg.id}/reactions`,
        a.cookie,
        { emoji: "👍", active: true },
      )
      await im.flushOutbox(realtime.publish)
      await Bun.sleep(120)

      type ReactionFrame = {
        payload: {
          reactions: { emoji: string; count: number; reactedByMe: boolean }[]
        }
      }
      const lastReaction = (frames: Record<string, unknown>[]) =>
        frames
          .map((f) => f.event as { type: string; payload: unknown } | undefined)
          .filter((e) => e?.type === "reaction.updated")
          .map((e) => e?.payload as ReactionFrame["payload"])
          .at(-1)

      const aLast = lastReaction(sA.received)
      const bLast = lastReaction(sB.received)
      expect(aLast?.reactions).toEqual([
        { emoji: "👍", count: 1, reactedByMe: true },
      ])
      expect(bLast?.reactions).toEqual([
        { emoji: "👍", count: 1, reactedByMe: false },
      ])
      expect(outsider).toBeDefined()
      const outsiderReact = await call(
        "PUT",
        `${conversations}/${ab}/messages/${msg.id}/reactions`,
        outsider.cookie,
        { emoji: "❤️", active: true },
      )
      expect(outsiderReact.status).toBe(404)

      await call(
        "PUT",
        `${conversations}/${ab}/messages/${msg.id}/reactions`,
        b.cookie,
        { emoji: "❤️", active: true },
      )
      const recalled = await call(
        "POST",
        `${conversations}/${ab}/messages/${msg.id}/recall`,
        a.cookie,
      )
      expect(recalled.status).toBe(200)
      expect(((await recalled.json()) as { status: string }).status).toBe(
        "recalled",
      )
      const page = await (
        await call("GET", `${conversations}/${ab}/messages`, b.cookie)
      ).json()
      const recalledRow = (
        page.items as {
          id: string
          parts: { text: string }[]
          reactions?: unknown[]
        }[]
      ).find((m) => m.id === msg.id)
      expect(recalledRow?.parts?.[0]?.text).toBe("")
      expect(recalledRow?.reactions).toBeUndefined()
      const reactAfterRecall = await call(
        "PUT",
        `${conversations}/${ab}/messages/${msg.id}/reactions`,
        a.cookie,
        { emoji: "👍", active: true },
      )
      expect(reactAfterRecall.status).toBe(404)
    } finally {
      sA.socket.close()
      sB.socket.close()
    }
  })

  test("recall permissions, window and attachment download blocking work across group roles", async () => {
    const [owner, member] = await Promise.all([
      account("RecOwner"),
      account("RecMember"),
    ])
    await makeFriends(owner, member)
    const groupRes = await call("POST", conversations, owner.cookie, {
      type: "group",
      title: "撤回测试群",
      peerActorIds: [member.actorId],
    })
    const groupId = ((await groupRes.json()) as { id: string }).id

    const att = await uploadFile(member, pngBytes, "image/png", "m.png")
    const mMsg = await send(member, groupId, "成员的图片", [att.id])
    // Owner admin can recall another member's message in group.
    const adminRecall = await call(
      "POST",
      `${conversations}/${groupId}/messages/${mMsg.id}/recall`,
      owner.cookie,
    )
    expect(adminRecall.status).toBe(200)
    // Attachment in recalled message is no longer downloadable even by uploader.
    expect((await download(att.id, member.cookie)).status).toBe(404)

    const m2 = await send(member, groupId, "成员第二条")
    // Member cannot recall owner's message; owner cannot recall non-group conversation without permission handled by role:
    const oMsg = await send(owner, groupId, "群主消息")
    expect(
      (
        await call(
          "POST",
          `${conversations}/${groupId}/messages/${oMsg.id}/recall`,
          member.cookie,
        )
      ).status,
    ).toBe(403)

    // Out-of-window sender recall returns 409.
    await sql`update flockai.messages set created_at = now() - interval '10 days' where id = ${m2.id}::uuid`
    const expired = await call(
      "POST",
      `${conversations}/${groupId}/messages/${m2.id}/recall`,
      member.cookie,
    )
    expect(expired.status).toBe(409)
  })

  test("forwarding copies attachments with independent ACL and hides invisible sources", async () => {
    const [a, b, c] = await Promise.all([
      account("FwdA"),
      account("FwdB"),
      account("FwdC"),
    ])
    const ab = await direct(a, b)
    const bc = await direct(b, c)
    const att = await uploadFile(a, pngBytes, "image/png", "src.png")
    const src = await send(a, ab, "转发的附件说明", [att.id])
    const privateMsg = await send(a, ab, "b 可见但目标测试隔离")

    const fwd = await call(
      "POST",
      `${conversations}/${bc}/messages/forward`,
      b.cookie,
      { targetConversationId: bc, messageIds: [src.id, crypto.randomUUID()] },
    )
    expect(fwd.status).toBe(200)
    const fwdBody = (await fwd.json()) as {
      items: {
        id: string
        forwarded?: boolean
        parts: { text: string }[]
        attachments?: { id: string }[]
      }[]
      failed: { messageId: string; code: string }[]
    }
    expect(fwdBody.items.length).toBe(1)
    expect(must(fwdBody.items[0]).forwarded).toBe(true)
    expect(must(fwdBody.items[0]).parts[0]?.text).toBe("转发的附件说明")
    const clonedId = must(fwdBody.items[0]).attachments?.[0]?.id
    expect(clonedId).toBeDefined()
    expect(clonedId).not.toBe(att.id)
    expect(fwdBody.failed).toEqual([
      { messageId: expect.any(String), code: "MESSAGE_NOT_VISIBLE" },
    ])

    // C can download forwarded copy in BC but still cannot download original attachment in AB.
    expect((await download(clonedId as string, c.cookie)).status).toBe(302)
    const copyRes = await fetch(
      (await download(clonedId as string, c.cookie)).headers.get(
        "location",
      ) as string,
    )
    expect(Buffer.from(await copyRes.arrayBuffer()).equals(pngBytes)).toBe(true)
    expect((await download(att.id, c.cookie)).status).toBe(404)
    expect(privateMsg.id).toBeDefined()
  })

  test("search escapes wildcards, respects visible boundaries and excludes recalled text; aroundSeq locates context", async () => {
    const [owner, late] = await Promise.all([
      account("SearchOwner"),
      account("SearchLate"),
    ])
    await makeFriends(owner, late)
    const gRes = await call("POST", conversations, owner.cookie, {
      type: "group",
      title: "搜索权限群",
      peerActorIds: [],
    })
    const gid = ((await gRes.json()) as { id: string }).id
    await send(owner, gid, "秘密词alpha 入群前不可见")
    await send(owner, gid, "完成率 100% 已达标")
    const filler = await send(owner, gid, "1000元 预算")
    await send(owner, gid, "普通后续消息")

    // Invite late member after secret message.
    const inviteRes = await call(
      "POST",
      `${conversations}/${gid}/members`,
      owner.cookie,
      { actorId: late.actorId },
    )
    expect(inviteRes.status).toBe(200)

    const lateSearch = await (
      await call(
        "GET",
        `/api/v1/search/messages?q=${encodeURIComponent("秘密词alpha")}`,
        late.cookie,
      )
    ).json()
    expect(lateSearch.items).toEqual([])

    const percent = await (
      await call(
        "GET",
        `/api/v1/search/messages?q=${encodeURIComponent("100%")}`,
        owner.cookie,
      )
    ).json()
    expect(percent.items.length).toBe(1)
    expect(must(percent.items[0]).text).toContain("完成率")

    // aroundSeq on visible message (filler seq) returns visible context after late boundary
    const hist = await (
      await call(
        "GET",
        `${conversations}/${gid}/messages?aroundSeq=${filler.seq}&limit=10`,
        owner.cookie,
      )
    ).json()
    const lateHist = await (
      await call(
        "GET",
        `${conversations}/${gid}/messages?aroundSeq=1&limit=10`,
        late.cookie,
      )
    ).json()
    expect(JSON.stringify(lateHist)).not.toContain("秘密词alpha")
    const seqs = (hist.items as { seq: string }[]).map((m) => Number(m.seq))
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y))
    expect(seqs.some((n) => String(n) === filler.seq)).toBe(true)

    // Recall the matching message -> excluded from search.
    const sentList = await (
      await call("GET", `${conversations}/${gid}/messages`, owner.cookie)
    ).json()
    const matchId = (
      sentList.items as {
        id: string
        text?: string
        parts: { text: string }[]
      }[]
    ).find((m) => (m.parts[0]?.text ?? "").includes("100%"))?.id as string
    await call(
      "POST",
      `${conversations}/${gid}/messages/${matchId}/recall`,
      owner.cookie,
    )
    const afterRecall = await (
      await call(
        "GET",
        `/api/v1/search/messages?q=${encodeURIComponent("100%")}`,
        owner.cookie,
      )
    ).json()
    expect(afterRecall.items).toEqual([])
  })

  test("group notices keep user message seq intact, group edit enforces roles and avatars are public to signed-in users", async () => {
    const [owner, member, viewer] = await Promise.all([
      account("GNOwner"),
      account("GNMember"),
      account("GNViewer"),
    ])
    await makeFriends(owner, member)
    const gRes = await call("POST", conversations, owner.cookie, {
      type: "group",
      title: "通知原群名",
      peerActorIds: [member.actorId],
    })
    expect(gRes.status).toBe(201)
    const gid = ((await gRes.json()) as { id: string }).id

    const first = await send(member, gid, "第一条群用户消息")
    expect(first.seq).toBe("1")

    const forbiddenEdit = await call(
      "PATCH",
      `${conversations}/${gid}`,
      member.cookie,
      {
        title: "成员试图改名",
      },
    )
    expect(forbiddenEdit.status).toBe(403)
    const okEdit = await call(
      "PATCH",
      `${conversations}/${gid}`,
      owner.cookie,
      {
        title: "新的群名称",
        announcement: "群公告：本周五评审",
      },
    )
    expect(okEdit.status).toBe(200)
    expect(
      okEdit.status === 200
        ? (
            (await okEdit.json()) as {
              conversation: { title: string; announcement?: string }
            }
          ).conversation
        : null,
    ).toMatchObject({
      title: "新的群名称",
      announcement: "群公告：本周五评审",
    })

    const hist = await (
      await call("GET", `${conversations}/${gid}/messages`, member.cookie)
    ).json()
    const notices = hist.notices as { text: string }[] | undefined
    expect(notices?.map((n) => n.text).join(" | ")).toContain("创建了群聊")
    expect(notices?.map((n) => n.text).join(" | ")).toContain("新的群名称")

    // Avatar purpose rules and download access.
    const badAvatar = await call(
      "POST",
      "/api/v1/attachments/upload",
      owner.cookie,
      {
        fileName: "a.txt",
        contentType: "text/plain",
        sizeBytes: 4,
        purpose: "avatar",
      },
    )
    expect(badAvatar.status).toBe(400)
    expect(((await badAvatar.json()) as { code: string }).code).toBe(
      "AVATAR_IMAGE_REQUIRED",
    )

    const avatar = await uploadFile(
      owner,
      pngBytes,
      "image/png",
      "me.png",
      "avatar",
    )
    const setRes = await call("POST", "/api/v1/me/avatar", owner.cookie, {
      attachmentId: avatar.id,
    })
    expect(setRes.status).toBe(200)
    const { image } = (await setRes.json()) as { image: string }
    expect(image).toBe(`/api/v1/attachments/${avatar.id}/download`)
    // Another signed-in user (not sharing a chat) can view the avatar; anonymous cannot.
    expect((await download(avatar.id, viewer.cookie)).status).toBe(302)
    expect((await download(avatar.id)).status).toBe(401)
  })
})

describe("M7.5 polish previews", () => {
  test("markdown last message preview and quote excerpt strip markdown markers and expose group previewNames", async () => {
    const [owner, member] = await Promise.all([
      account("PreviewOwner"),
      account("PreviewMember"),
    ])
    await makeFriends(owner, member)
    const gRes = await call("POST", conversations, owner.cookie, {
      type: "group",
      title: "摘要清洗群",
      peerActorIds: [member.actorId],
    })
    expect(gRes.status).toBe(201)
    const gid = ((await gRes.json()) as { id: string }).id

    const sent = await call(
      "POST",
      `${conversations}/${gid}/messages`,
      member.cookie,
      {
        clientMessageId: crypto.randomUUID(),
        text: "**加粗重点**请见 [方案](https://example.com) 与 `代码`",
        format: "markdown",
      },
    )
    expect(sent.status).toBe(200)
    const sentBody = (await sent.json()) as { id: string }

    const listBody = (await (
      await call("GET", `${conversations}?scope=all&offset=0`, owner.cookie)
    ).json()) as {
      items: {
        id: string
        previewNames?: string[]
        lastMessage?: { preview: string }
      }[]
    }
    const item = must(listBody.items.find((entry) => entry.id === gid))
    expect(item.lastMessage?.preview).toBe("加粗重点请见 方案 与 代码")
    expect(item.previewNames?.length).toBeGreaterThan(0)

    const reply = await call(
      "POST",
      `${conversations}/${gid}/messages`,
      owner.cookie,
      {
        clientMessageId: crypto.randomUUID(),
        text: "收到",
        replyToMessageId: sentBody.id,
      },
    )
    expect(reply.status).toBe(200)
    const replyBody = (await reply.json()) as {
      reply?: { excerpt: string }
    }
    expect(replyBody.reply?.excerpt).toBe("加粗重点请见 方案 与 代码")
  })
})
