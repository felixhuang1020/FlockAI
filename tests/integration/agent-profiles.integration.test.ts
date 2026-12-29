import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { openDatabase } from "@flockai/database"
import {
  createAttachmentService,
  createIm,
  createS3AttachmentStorage,
} from "@flockai/im"
import { agentRecordSchema, meSchema } from "@flockai/protocol"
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
const im = createIm(db)
const auth = createAuth(
  db,
  origin,
  "ms6-02-profile-integration-secret-not-for-production",
)
const limits = readImConfig({
  IM_WRITES_PER_MINUTE: "5000",
  IM_RECALL_WINDOW_HOURS: "72",
})
const attachmentLimits = readAttachmentLimits({})
const s3Endpoint = testS3Endpoint()
const storage = createS3AttachmentStorage({
  endpoint: s3Endpoint,
  publicEndpoint: s3Endpoint,
  bucket: `flockai-ms602-test-${crypto.randomUUID().slice(0, 6)}`,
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
const realtime = createRealtime({
  auth,
  db,
  im,
  appOrigin: origin,
  limits,
})

const originalCatalog = process.env.AGENT_MODELS
process.env.AGENT_MODELS =
  '[{"provider":"openai","model":"gpt-ms602","apiProtocol":"openai-chat"}]'

const app = createApp(
  origin,
  async () => {},
  { auth, db },
  {
    im,
    realtime,
    limits,
    attachments: { service: attachmentService, limits: attachmentLimits },
    modelConnections: {
      masterSecret: "ms6-02-master-secret-for-test-0123456789",
      allowPrivateBaseUrl: true,
    },
  },
)

const pngBytes = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)

type User = { cookie: string; actorId: string; userId: string }

afterAll(async () => {
  if (originalCatalog === undefined) delete process.env.AGENT_MODELS
  else process.env.AGENT_MODELS = originalCatalog
  realtime.stop()
  await Promise.all([close(), sql.close()])
})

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

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error("Expected value")
  return value
}

async function account(name: string): Promise<User> {
  const response = await auth.api.signUpEmail({
    body: {
      name,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Profile bot password 123!",
    },
    asResponse: true,
  })
  expect(response.status).toBe(200)
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.includes("session_token="))
    ?.split(";")[0]
  if (!cookie) throw new Error("Missing session cookie")
  const me = meSchema.parse(
    await (await call("GET", "/api/v1/me", cookie)).json(),
  )
  return { cookie, actorId: me.actor.id, userId: me.user.id }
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

async function uploadAvatar(user: User) {
  const reserve = await call(
    "POST",
    "/api/v1/attachments/upload",
    user.cookie,
    {
      fileName: "bot-avatar.png",
      contentType: "image/png",
      sizeBytes: pngBytes.length,
      purpose: "avatar",
    },
  )
  expect(reserve.status).toBe(201)
  const { id, uploadUrl } = (await reserve.json()) as {
    id: string
    uploadUrl: string
  }
  const put = await fetch(uploadUrl, {
    method: "PUT",
    body: new Uint8Array(pngBytes),
  })
  expect(put.status).toBe(200)
  const done = await call(
    "POST",
    `/api/v1/attachments/${id}/complete`,
    user.cookie,
    {},
  )
  expect(done.status).toBe(200)
  return id
}

const agentsPath = "/api/v1/agents"

function baseSettings(extra: Record<string, unknown> = {}) {
  return {
    name: "资料测试智能体",
    instructions: "按资料配置回答。",
    model: { provider: "openai", model: "gpt-ms602" },
    textStats: false,
    ...extra,
  }
}

describe("MS6-02 profile appearance, least-used assignment, tool grants and custom avatar ACL", () => {
  test("leastUsedAppearance assigns ten distinct shape-color combinations on automatic creation", async () => {
    const user = await account("LookLeast")
    const pairs = new Set<string>()
    for (let i = 0; i < 10; i++) {
      const res = await call("POST", agentsPath, user.cookie, {
        ...baseSettings(),
        name: `自动外观${i}`,
      })
      expect(res.status).toBe(201)
      const bot = agentRecordSchema.parse(await res.json())
      expect(bot.color).toBeTruthy()
      expect(bot.avatar).toBeTruthy()
      pairs.add(`${bot.avatar}:${bot.color}`)
    }
    expect(pairs.size).toBe(10)
  })

  test("drawer tool grant toggle persists text_stats permission and preserves skills when omitted", async () => {
    const owner = await account("GrantOwner")
    const outsider = await account("GrantOutsider")
    const skills = [
      { name: "摘要", description: "提炼重点", body: "按三条列出要点" },
      { name: "润色", description: "精简表达", body: "去掉口语填充" },
    ]
    const createRes = await call("POST", agentsPath, owner.cookie, {
      ...baseSettings({ skills }),
    })
    expect(createRes.status).toBe(201)
    const bot = agentRecordSchema.parse(await createRes.json())

    expect(
      (
        await call(
          "PATCH",
          `${agentsPath}/${bot.id}`,
          outsider.cookie,
          baseSettings({ textStats: true }),
        )
      ).status,
    ).toBe(404)

    const grantRes = await call(
      "PATCH",
      `${agentsPath}/${bot.id}`,
      owner.cookie,
      {
        ...baseSettings({ skills: bot.skills }),
        description: bot.description,
        avatar: bot.avatar,
        color: bot.color,
        textStats: true,
      },
    )
    expect(grantRes.status).toBe(200)
    expect(agentRecordSchema.parse(await grantRes.json()).textStats).toBe(true)
    let grants = await sql`
      select name from flockai.agent_tool_permissions where agent_id = ${bot.id}
    `
    expect(grants.map((row: { name: string }) => row.name)).toEqual([
      "text_stats",
    ])

    // Omit skills field -> existing skills preserved from DB.
    const revokeRes = await call(
      "PATCH",
      `${agentsPath}/${bot.id}`,
      owner.cookie,
      baseSettings({ textStats: false }),
    )
    expect(revokeRes.status).toBe(200)
    const revoked = agentRecordSchema.parse(await revokeRes.json())
    expect(revoked.textStats).toBe(false)
    expect(revoked.skills?.map((item) => item.name)).toEqual(["摘要", "润色"])
    grants = await sql`
      select name from flockai.agent_tool_permissions where agent_id = ${bot.id}
    `
    expect(grants.length).toBe(0)
  })

  test("custom avatar upload binds to bot, renders in private/group DTOs and respects download and owner ACL", async () => {
    const owner = await account("AvOwner")
    const peer = await account("AvPeer")
    const stranger = await account("AvStranger")
    await makeFriends(owner, peer)

    const botRes = await call("POST", agentsPath, owner.cookie, {
      ...baseSettings({ name: "自定义头像助手", color: "fjord" }),
    })
    const bot = agentRecordSchema.parse(await botRes.json())
    expect(bot.color).toBe("fjord")

    const avatarId = await uploadAvatar(owner)
    const bindRes = await call(
      "PATCH",
      `${agentsPath}/${bot.id}`,
      owner.cookie,
      {
        ...baseSettings({ name: "自定义头像助手", color: "fjord" }),
        avatar: bot.avatar,
        description: "绑定自定义头像的职责简介",
        avatarAttachmentId: avatarId,
      },
    )
    expect(bindRes.status).toBe(200)

    // Stranger cannot bind owner's uploaded avatar attachment.
    const foreignBind = await call(
      "PATCH",
      `${agentsPath}/${bot.id}`,
      stranger.cookie,
      baseSettings({ avatarAttachmentId: avatarId }),
    )
    expect(foreignBind.status).toBe(400)
    expect(
      (
        await call(
          "PATCH",
          `${agentsPath}/${bot.id}`,
          stranger.cookie,
          baseSettings({ description: "尝试篡改" }),
        )
      ).status,
    ).toBe(404)
    const stillOwnerView = (await (
      await call("GET", `${agentsPath}/${bot.id}`, owner.cookie)
    ).json()) as { avatarAttachmentId?: string }
    expect(stillOwnerView.avatarAttachmentId).toBe(avatarId)
    const strangerBotRes = await call("POST", agentsPath, stranger.cookie, {
      ...baseSettings(),
      avatarAttachmentId: avatarId,
    })
    expect(strangerBotRes.status).toBe(400)

    // Create direct chat and group with peer + bot.
    const direct = await im.startDirect(owner.actorId, bot.actorId)
    if (!direct) throw new Error("Direct missing")
    const detail = (await (
      await call("GET", `/api/v1/conversations/${direct.id}`, owner.cookie)
    ).json()) as { conversation: { peer?: { image?: string } } }
    expect(detail.conversation.peer?.image).toBe(
      `/api/v1/attachments/${avatarId}/download`,
    )

    const gRes = await call("POST", "/api/v1/conversations", owner.cookie, {
      type: "group",
      title: "头像测试群",
      peerActorIds: [peer.actorId],
    })
    const gid = ((await gRes.json()) as { id: string }).id
    expect(
      (
        await call(
          "POST",
          `/api/v1/conversations/${gid}/members`,
          owner.cookie,
          { actorId: bot.actorId, agentDataNoticeAccepted: true },
        )
      ).status,
    ).toBe(200)
    const gDetail = (await (
      await call("GET", `/api/v1/conversations/${gid}`, peer.cookie)
    ).json()) as {
      members: {
        actorId: string
        image?: string
        agent?: { color?: string }
      }[]
    }
    const botMember = must(
      gDetail.members.find((m) => m.actorId === bot.actorId),
    )
    expect(botMember.image).toBe(`/api/v1/attachments/${avatarId}/download`)
    expect(botMember.agent?.color).toBe("fjord")

    // Group peer (signed in, member of shared group with bot) can download; anonymous cannot.
    expect(
      (
        await call(
          "GET",
          `/api/v1/attachments/${avatarId}/download`,
          peer.cookie,
        )
      ).status,
    ).toBe(302)
    expect(
      (await call("GET", `/api/v1/attachments/${avatarId}/download`)).status,
    ).toBe(401)
  })
})
