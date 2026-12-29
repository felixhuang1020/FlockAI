import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { listOrphanAttachments, openDatabase } from "@flockai/database"
import {
  createAttachmentService,
  createIm,
  createS3AttachmentStorage,
} from "@flockai/im"
import {
  agentRecordSchema,
  conversationDetailSchema,
  type GroupSharedItem,
  groupSharedPageSchema,
  meSchema,
} from "@flockai/protocol"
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
  "ms6-05-group-collab-secret-never-for-production",
)
const im = createIm(db)
const limits = readImConfig({
  IM_WRITES_PER_MINUTE: "5000",
  IM_RECALL_WINDOW_HOURS: "72",
})
const attachmentLimits = readAttachmentLimits({})
const s3Endpoint = testS3Endpoint()
const storage = createS3AttachmentStorage({
  endpoint: s3Endpoint,
  publicEndpoint: s3Endpoint,
  bucket: `flockai-ms605-test-${crypto.randomUUID().slice(0, 6)}`,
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
const originalModels = process.env.AGENT_MODELS
process.env.AGENT_MODELS = '[{"provider":"openai","model":"ms605-model"}]'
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

afterAll(async () => {
  if (originalModels === undefined) delete process.env.AGENT_MODELS
  else process.env.AGENT_MODELS = originalModels
  realtime.stop()
  await Promise.all([close(), sql.close()])
})

const conversationsPath = "/api/v1/conversations"
const pngBytes = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)

type User = { cookie: string; actorId: string }

function call(method: string, path: string, cookie?: string, body?: object) {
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

async function account(name: string): Promise<User> {
  const response = await auth.api.signUpEmail({
    body: {
      name,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Isolated group password 123!",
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
  return { cookie: signed, actorId: me.actor.id }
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

async function makeGroup(
  owner: User,
  title: string,
  peers: User[],
): Promise<string> {
  const res = await call("POST", conversationsPath, owner.cookie, {
    type: "group",
    title,
    peerActorIds: peers.map((p) => p.actorId),
  })
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

async function send(
  user: User,
  groupId: string,
  text: string,
  attachmentIds?: string[],
) {
  const res = await call(
    "POST",
    `${conversationsPath}/${groupId}/messages`,
    user.cookie,
    {
      clientMessageId: crypto.randomUUID(),
      text,
      ...(attachmentIds ? { attachmentIds } : {}),
    },
  )
  expect(res.status).toBe(200)
  return ((await res.json()) as { id: string; seq: string }).id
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

async function shared(
  user: User,
  groupId: string,
  query: string,
): Promise<{
  status: number
  items: GroupSharedItem[]
  nextCursor: string | null
}> {
  const res = await call(
    "GET",
    `${conversationsPath}/${groupId}/shared${query}`,
    user.cookie,
  )
  if (res.status !== 200)
    return { status: res.status, items: [], nextCursor: null }
  const page = groupSharedPageSchema.parse(await res.json())
  return { status: 200, items: page.items, nextCursor: page.nextCursor }
}

describe("MS6-05 group collaboration and shared media", () => {
  test("permission policies gate member invites/edits, only admins change policies and agents stay members", async () => {
    const owner = await account("PolicyOwner")
    const member = await account("PolicyMember")
    const extra = await account("PolicyExtra")
    await makeFriends(owner, member)
    await makeFriends(member, extra)
    const gid = await makeGroup(owner, "权限策略群", [member])

    const botRes = await call("POST", "/api/v1/agents", owner.cookie, {
      name: "权限测试机器人",
      instructions: "仅用于测试角色。",
      model: { provider: "openai", model: "ms605-model" },
      avatar: "orbit",
      color: "clay",
      textStats: false,
    })
    expect(botRes.status).toBe(201)
    const bot = agentRecordSchema.parse(await botRes.json())
    await call("POST", `${conversationsPath}/${gid}/members`, owner.cookie, {
      actorId: bot.actorId,
      agentDataNoticeAccepted: true,
    })

    const initial = conversationDetailSchema.parse(
      await (
        await call("GET", `${conversationsPath}/${gid}`, owner.cookie)
      ).json(),
    )
    expect(
      initial.conversation.type === "group" &&
        initial.conversation.invitePolicy,
    ).toBe("admins")
    expect(
      initial.conversation.type === "group" &&
        initial.conversation.editInfoPolicy,
    ).toBe("admins")

    // Default: regular member cannot edit group info or invite human friends.
    expect(
      (
        await call("PATCH", `${conversationsPath}/${gid}`, member.cookie, {
          title: "成员改名",
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await call(
          "POST",
          `${conversationsPath}/${gid}/members`,
          member.cookie,
          { actorId: extra.actorId },
        )
      ).status,
    ).toBe(403)

    // Only owner/admin can change the policies themselves.
    expect(
      (
        await call("PATCH", `${conversationsPath}/${gid}`, member.cookie, {
          invitePolicy: "all",
        })
      ).status,
    ).toBe(403)
    const setPolicies = await call(
      "PATCH",
      `${conversationsPath}/${gid}`,
      owner.cookie,
      {
        invitePolicy: "all",
        editInfoPolicy: "all",
      },
    )
    expect(setPolicies.status).toBe(200)
    const updated = conversationDetailSchema.parse(await setPolicies.json())
    expect(
      updated.conversation.type === "group" &&
        updated.conversation.invitePolicy,
    ).toBe("all")
    expect(
      updated.conversation.type === "group" &&
        updated.conversation.editInfoPolicy,
    ).toBe("all")

    // With editInfoPolicy=all regular member can edit title/announcement.
    const memberEdit = await call(
      "PATCH",
      `${conversationsPath}/${gid}`,
      member.cookie,
      {
        title: "成员已改名",
        announcement: "成员更新的公告",
      },
    )
    expect(memberEdit.status).toBe(200)
    expect(
      ((await memberEdit.json()) as { conversation: { title: string } })
        .conversation.title,
    ).toBe("成员已改名")

    // With invitePolicy=all regular member can invite accepted friends, but still cannot touch policies.
    const invited = await call(
      "POST",
      `${conversationsPath}/${gid}/members`,
      member.cookie,
      {
        actorId: extra.actorId,
      },
    )
    expect(invited.status).toBe(200)
    expect(
      (
        await call("PATCH", `${conversationsPath}/${gid}`, member.cookie, {
          invitePolicy: "admins",
        })
      ).status,
    ).toBe(403)

    // Agent role is always member and cannot be promoted to admin.
    expect(
      (
        await call(
          "PATCH",
          `${conversationsPath}/${gid}/members/${bot.actorId}`,
          owner.cookie,
          { role: "admin" },
        )
      ).status,
    ).toBe(403)
    const detailNow = conversationDetailSchema.parse(
      await (
        await call("GET", `${conversationsPath}/${gid}`, owner.cookie)
      ).json(),
    )
    expect(detailNow.members.find((m) => m.actorId === bot.actorId)?.role).toBe(
      "member",
    )
    expect(
      detailNow.members.find((m) => m.agent && m.role !== "member"),
    ).toBeUndefined()

    // Non-member cannot access detail or shared endpoint.
    const outsider = await account("PolicyOutsider")
    expect(
      (
        await call(
          "GET",
          `${conversationsPath}/${gid}/shared?kind=link`,
          outsider.cookie,
        )
      ).status,
    ).toBe(404)
  })

  test("group custom avatar validates uploader, serves members, blocks orphan cleanup and resets to mosaic", async () => {
    const owner = await account("AvatarOwner")
    const member = await account("AvatarMember")
    await makeFriends(owner, member)
    const gid = await makeGroup(owner, "头像测试群", [member])
    const avatar = await uploadFile(
      owner,
      pngBytes,
      "image/png",
      "group.png",
      "avatar",
    )

    const bound = await call(
      "PATCH",
      `${conversationsPath}/${gid}`,
      owner.cookie,
      {
        avatarAttachmentId: avatar.id,
      },
    )
    expect(bound.status).toBe(200)
    const boundDetail = conversationDetailSchema.parse(await bound.json())
    expect(
      boundDetail.conversation.type === "group" &&
        boundDetail.conversation.avatarAttachmentId,
    ).toBe(avatar.id)

    // Appears in conversation list and header/members can download; anonymous cannot.
    const listRes = await call(
      "GET",
      `${conversationsPath}?scope=all`,
      member.cookie,
    )
    const listBody = (await listRes.json()) as {
      items: { id: string; avatarAttachmentId?: string | null }[]
    }
    expect(listBody.items.find((i) => i.id === gid)?.avatarAttachmentId).toBe(
      avatar.id,
    )
    expect(
      (
        await call(
          "GET",
          `/api/v1/attachments/${avatar.id}/download`,
          member.cookie,
        )
      ).status,
    ).toBe(302)
    expect(
      (await call("GET", `/api/v1/attachments/${avatar.id}/download`)).status,
    ).toBe(401)

    // Bound group avatar is excluded from orphan cleanup candidates.
    const orphansBound = await listOrphanAttachments(
      db,
      new Date(Date.now() + 60_000),
      500,
      [avatar.id],
    )
    expect(orphansBound.some((row) => row.id === avatar.id)).toBe(false)

    // Regular member with editInfoPolicy=admins cannot reset it; another user's avatar rejected for owner.
    expect(
      (
        await call("PATCH", `${conversationsPath}/${gid}`, member.cookie, {
          avatarAttachmentId: null,
        })
      ).status,
    ).toBe(403)
    const memberAvatar = await uploadFile(
      member,
      pngBytes,
      "image/png",
      "other.png",
      "avatar",
    )
    const stolen = await call(
      "PATCH",
      `${conversationsPath}/${gid}`,
      owner.cookie,
      {
        avatarAttachmentId: memberAvatar.id,
      },
    )
    expect(stolen.status).toBe(400)
    expect(((await stolen.json()) as { code: string }).code).toBe(
      "ATTACHMENT_NOT_USABLE",
    )

    // Reset to mosaic.
    const reset = await call(
      "PATCH",
      `${conversationsPath}/${gid}`,
      owner.cookie,
      {
        avatarAttachmentId: null,
      },
    )
    expect(reset.status).toBe(200)
    const resetDetail = conversationDetailSchema.parse(await reset.json())
    expect(
      resetDetail.conversation.type === "group" &&
        resetDetail.conversation.avatarAttachmentId,
    ).toBeNull()
    const orphansAfter = await listOrphanAttachments(
      db,
      new Date(Date.now() + 60_000),
      500,
      [avatar.id],
    )
    expect(orphansAfter.some((row) => row.id === avatar.id)).toBe(true)
  })

  test("shared media/links filter by membership, visibleAfterSeq, recall and paginate without external fetch", async () => {
    const owner = await account("MediaOwner")
    const member = await account("MediaMember")
    const late = await account("MediaLate")
    await makeFriends(owner, member)
    await makeFriends(owner, late)
    const gid = await makeGroup(owner, "共享面板群", [member])

    const img1 = await uploadFile(owner, pngBytes, "image/png", "first.png")
    const file1 = await uploadFile(
      member,
      Buffer.from("hello shared text file", "utf8"),
      "text/plain",
      "notes.txt",
    )
    await send(owner, gid, "第一张图", [img1.id])
    await send(member, gid, "一份共享文档", [file1.id])
    await send(
      owner,
      gid,
      "文档见 https://docs.example.com/guide?p=1。镜像 https://mirror.example.org/a 与凭据 https://bob:pw@secure.example.net/x#s 禁止 javascript:alert(1) 内网 http://169.254.169.254/meta",
    )
    for (let i = 0; i < 5; i++) {
      await send(owner, gid, `更多链接 ${i}：https://l${i}.example.com/page`)
    }
    const img2 = await uploadFile(owner, pngBytes, "image/png", "second.png")
    await send(owner, gid, "第二张图", [img2.id])

    // Non-member rejected on shared endpoints.
    const outsider = await account("MediaOutsider")
    expect(
      (
        await call(
          "GET",
          `${conversationsPath}/${gid}/shared?kind=image`,
          outsider.cookie,
        )
      ).status,
    ).toBe(404)

    // Image vs file separation and sender metadata.
    const images = await shared(member, gid, "?kind=image&limit=20")
    expect(images.status).toBe(200)
    const imageIds = images.items.flatMap((i) =>
      i.kind === "image" ? [i.attachmentId] : [],
    )
    expect(imageIds).toContain(img1.id)
    expect(imageIds).toContain(img2.id)

    const files = await shared(member, gid, "?kind=file")
    expect(
      files.items.some(
        (i) =>
          i.kind === "file" &&
          i.attachmentId === file1.id &&
          i.fileName === "notes.txt",
      ),
    ).toBe(true)
    expect(files.items.every((i) => i.kind === "file")).toBe(true)

    // Media cursor pagination (limit=1) walks all images once without duplicates.
    const seenMedia: string[] = []
    let mediaCursor: string | null = null
    do {
      const page = await shared(
        member,
        gid,
        `?kind=image&limit=1${mediaCursor ? `&cursor=${encodeURIComponent(mediaCursor)}` : ""}`,
      )
      expect(page.items.length).toBeLessThanOrEqual(1)
      for (const item of page.items)
        if (item.kind === "image") seenMedia.push(item.attachmentId)
      mediaCursor = page.nextCursor
    } while (mediaCursor)
    expect([...seenMedia].sort()).toEqual([img1.id, img2.id].sort())

    // Links are parsed domains/URLs only; no credentials or non-http schemes.
    const links = await shared(member, gid, "?kind=link&limit=50")
    const urls = links.items.flatMap((i) => (i.kind === "link" ? [i.url] : []))
    expect(urls).toContain("https://docs.example.com/guide?p=1")
    expect(urls).toContain("https://mirror.example.org/a")
    expect(urls).toContain("https://secure.example.net/x")
    expect(urls.some((u) => u.includes("bob:pw"))).toBe(false)
    expect(urls.some((u) => u.includes("javascript"))).toBe(false)
    expect(links.items.every((i) => i.kind === "link")).toBe(true)

    // Link pagination by source-message cursor has no duplicates and terminates.
    const linkKeys: string[] = []
    let linkCursor: string | null = null
    do {
      const page = await shared(
        member,
        gid,
        `?kind=link&limit=2${linkCursor ? `&cursor=${encodeURIComponent(linkCursor)}` : ""}`,
      )
      for (const item of page.items)
        if (item.kind === "link") linkKeys.push(`${item.messageId}:${item.url}`)
      linkCursor = page.nextCursor
    } while (linkCursor)
    expect(linkKeys.length).toBeGreaterThanOrEqual(8)
    expect(new Set(linkKeys).size).toBe(linkKeys.length)

    // Recalled image disappears from shared images.
    const msgRes = await call(
      "GET",
      `${conversationsPath}/${gid}/messages?limit=10`,
      owner.cookie,
    )
    const msgList = (await msgRes.json()) as {
      items: { id: string; attachments?: { id: string }[] }[]
    }
    const msgWithImg2 = msgList.items.find((m) =>
      m.attachments?.some((a) => a.id === img2.id),
    )
    expect(msgWithImg2).toBeDefined()
    if (msgWithImg2) {
      const recall = await call(
        "POST",
        `${conversationsPath}/${gid}/messages/${msgWithImg2.id}/recall`,
        owner.cookie,
        {},
      )
      expect(recall.status).toBe(200)
    }
    const afterRecall = await shared(member, gid, "?kind=image")
    expect(
      afterRecall.items.some(
        (i) => i.kind === "image" && i.attachmentId === img2.id,
      ),
    ).toBe(false)

    // Late joiner only sees shared items after their visibleAfterSeq boundary.
    await call("POST", `${conversationsPath}/${gid}/members`, owner.cookie, {
      actorId: late.actorId,
    })
    const lateImages = await shared(late, gid, "?kind=image")
    const lateLinks = await shared(late, gid, "?kind=link")
    expect(lateImages.items).toHaveLength(0)
    expect(lateLinks.items).toHaveLength(0)
    await send(owner, gid, "新人可见链接 https://after-join.example.com/x")
    const lateLinksNow = await shared(late, gid, "?kind=link")
    expect(
      lateLinksNow.items.some(
        (i) => i.kind === "link" && i.host === "after-join.example.com",
      ),
    ).toBe(true)

    // Removed member loses access to /shared immediately.
    await call(
      "DELETE",
      `${conversationsPath}/${gid}/members/${late.actorId}`,
      owner.cookie,
    )
    expect(
      (
        await call(
          "GET",
          `${conversationsPath}/${gid}/shared?kind=link`,
          late.cookie,
        )
      ).status,
    ).toBe(404)
  })
})
