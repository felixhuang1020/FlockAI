import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { listOrphanAttachments, openDatabase } from "@flockai/database"
import { createIm } from "@flockai/im"
import {
  agentRecordSchema,
  botTemplateListSchema,
  conversationDetailSchema,
  historyPageSchema,
  meSchema,
} from "@flockai/protocol"
import { SQL } from "bun"
import { createApp } from "../../apps/server/src/app"
import { readImConfig } from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const masterSecret = "ms6-01-template-master-secret-987654321"
const url = testDatabaseUrl()
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const im = createIm(db)
const auth = createAuth(
  db,
  origin,
  "ms6-01-template-integration-secret-not-for-production",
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

const originalCatalog = process.env.AGENT_MODELS
process.env.AGENT_MODELS =
  '[{"provider":"openai","model":"gpt-template-test","apiProtocol":"openai-chat"}]'

afterAll(async () => {
  if (originalCatalog === undefined) delete process.env.AGENT_MODELS
  else process.env.AGENT_MODELS = originalCatalog
  realtime.stop()
  await Promise.all([close(), sql.close()])
})

const app = createApp(
  origin,
  async () => {},
  { auth, db },
  {
    im,
    realtime,
    limits,
    modelConnections: {
      masterSecret,
      allowPrivateBaseUrl: true,
    },
  },
)

type User = { cookie: string; actorId: string; userId: string }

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
  if (value === undefined || value === null)
    throw new Error("Expected value to be present")
  return value
}

async function account(name: string): Promise<User> {
  const response = await auth.api.signUpEmail({
    body: {
      name,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Template bot password 123!",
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

type TemplateResult = {
  agent: {
    id: string
    actorId: string
    name: string
    sourceTemplateId?: string
    skills?: { name: string }[]
    textStats: boolean
  }
  conversationId: string
  created: boolean
}

const usePath = "/api/v1/agent-templates/from-template"

describe("MS6-01 bot templates catalog, idempotent creation and preset welcome", () => {
  test("lists 5 original Chinese templates with version/sample/skills/welcome data", async () => {
    const user = await account("TplCatalog")
    const res = await call("GET", "/api/v1/agent-templates", user.cookie)
    expect(res.status).toBe(200)
    const parsed = botTemplateListSchema.parse(await res.json())
    expect(parsed.items.map((item) => item.id).sort()).toEqual(
      [
        "code-reviewer",
        "general-assistant",
        "reading-digest",
        "study-tutor",
        "writing-polisher",
      ].sort(),
    )
    for (const template of parsed.items) {
      expect(template.sample.length).toBeGreaterThan(20)
      expect(template.welcomeMessage.length).toBeGreaterThan(10)
      expect(template.skills.length).toBeGreaterThanOrEqual(1)
      expect(template.quickPrompts.length).toBeGreaterThanOrEqual(3)
    }
  })

  test("idempotent creation with concurrent requests creates one bot, zero hidden runs and one preset welcome message", async () => {
    const user = await account("TplCreator")
    const list = botTemplateListSchema.parse(
      await (await call("GET", "/api/v1/agent-templates", user.cookie)).json(),
    )
    const tpl = must(list.items.find((item) => item.id === "general-assistant"))
    const body = {
      templateId: tpl.id,
      version: tpl.version,
      model: {
        provider: "openai",
        model: "gpt-template-test",
      },
    }

    const first = await call("POST", usePath, user.cookie, body)
    expect(first.status).toBe(201)
    const firstData = (await first.json()) as TemplateResult
    expect(firstData.created).toBe(true)
    expect(firstData.agent.sourceTemplateId).toBe(tpl.id)
    expect(firstData.agent.textStats).toBe(false)
    expect(firstData.agent.skills?.length).toBeGreaterThanOrEqual(1)

    // Concurrent duplicate requests must all converge to the same bot and conversation.
    const concurrent = await Promise.all([
      call("POST", usePath, user.cookie, body),
      call("POST", usePath, user.cookie, body),
      call("POST", usePath, user.cookie, body),
    ])
    expect(concurrent.map((res) => res.status).sort()).toEqual([200, 200, 200])
    const concurrentData = (await Promise.all(
      concurrent.map((res) => res.json()),
    )) as TemplateResult[]
    for (const entry of concurrentData) {
      expect(entry.created).toBe(false)
      expect(entry.agent.id).toBe(firstData.agent.id)
      expect(entry.conversationId).toBe(firstData.conversationId)
    }

    // Zero hidden runs and zero tool permissions granted by default.
    const runCount = await sql`
      select count(*)::int as count from flockai.agent_runs
      where agent_id = ${firstData.agent.id}
    `
    expect(runCount[0]?.count).toBe(0)
    const permCount = await sql`
      select count(*)::int as count from flockai.agent_tool_permissions
      where agent_id = ${firstData.agent.id}
    `
    expect(permCount[0]?.count).toBe(0)

    // Exactly one persisted welcome message from bot actor with seq=1 and expected text.
    const history = historyPageSchema.parse(
      await (
        await call(
          "GET",
          `/api/v1/conversations/${firstData.conversationId}/messages`,
          user.cookie,
        )
      ).json(),
    )
    expect(history.items.length).toBe(1)
    expect(history.items[0]?.senderActorId).toBe(firstData.agent.actorId)
    const firstPart = history.items[0]?.parts[0]
    expect(firstPart?.type).toBe("text")
    expect(firstPart && firstPart.type === "text" ? firstPart.text : "").toBe(
      tpl.welcomeMessage,
    )
    expect(history.items[0]?.seq).toBe("1")

    // Detail peer exposes quickPrompts for starter chips.
    const detail = conversationDetailSchema.parse(
      await (
        await call(
          "GET",
          `/api/v1/conversations/${firstData.conversationId}`,
          user.cookie,
        )
      ).json(),
    )
    expect(detail.conversation.type).toBe("direct")
    if (detail.conversation.type === "direct") {
      expect(detail.conversation.peer.agent?.quickPrompts).toEqual(
        tpl.quickPrompts,
      )
    }

    // Editing name/instructions preserves template metadata so idempotency holds.
    const patch = await call(
      "PATCH",
      `/api/v1/agents/${firstData.agent.id}`,
      user.cookie,
      {
        name: "我的日常小助手",
        instructions: "用户自定义后的助手人设。",
        avatar: "spark",
        textStats: false,
        model: body.model,
      },
    )
    expect(patch.status).toBe(200)
    const patched = (await patch.json()) as {
      sourceTemplateId?: string
      skills?: { name: string }[]
    }
    expect(patched.sourceTemplateId).toBe(tpl.id)
    expect(patched.skills?.length).toBe(tpl.skills.length)

    const afterEditUse = await call("POST", usePath, user.cookie, body)
    expect(afterEditUse.status).toBe(200)
    expect(((await afterEditUse.json()) as TemplateResult).agent.id).toBe(
      firstData.agent.id,
    )

    // Custom duplicate path creates an independent bot without template idempotency key.
    const customCopy = await call("POST", "/api/v1/agents", user.cookie, {
      name: "手动复制出来的助手",
      instructions: tpl.instructions,
      avatar: "spark",
      textStats: false,
      model: body.model,
    })
    expect(customCopy.status).toBe(201)
    const copyAgent = (await customCopy.json()) as {
      id: string
      sourceTemplateId?: string
    }
    expect(copyAgent.id).not.toBe(firstData.agent.id)
    expect(copyAgent.sourceTemplateId).toBeUndefined()

    // Only one active bot for this template id exists for user.
    const dir = (await (
      await call("GET", "/api/v1/agents", user.cookie)
    ).json()) as {
      items: { id: string; sourceTemplateId?: string; enabled: boolean }[]
    }
    expect(
      dir.items.filter(
        (item) => item.sourceTemplateId === tpl.id && item.enabled,
      ).length,
    ).toBe(1)
  })

  test("template version mismatch, unknown template, foreign model connection and archived behavior", async () => {
    const a = await account("TplGuardA")
    const b = await account("TplGuardB")
    const list = botTemplateListSchema.parse(
      await (await call("GET", "/api/v1/agent-templates", a.cookie)).json(),
    )
    const tpl = must(list.items.find((item) => item.id === "code-reviewer"))
    const model = {
      provider: "openai",
      model: "gpt-template-test",
    }

    const badVersion = await call("POST", usePath, a.cookie, {
      templateId: tpl.id,
      version: tpl.version + 1,
      model,
    })
    expect(badVersion.status).toBe(409)
    expect(((await badVersion.json()) as { code: string }).code).toBe(
      "TEMPLATE_VERSION_CHANGED",
    )

    const unknownTpl = await call("POST", usePath, a.cookie, {
      templateId: "missing-template",
      version: 1,
      model,
    })
    expect(unknownTpl.status).toBe(404)
    expect(((await unknownTpl.json()) as { code: string }).code).toBe(
      "TEMPLATE_NOT_FOUND",
    )

    const bConn = (await (
      await call("POST", "/api/v1/model-connections", b.cookie, {
        provider: "openai-compatible",
        apiProtocol: "openai-chat",
        label: "B 的连接",
        baseUrl: "http://127.0.0.1:9/v1",
        apiKey: "sk-b-secret-123456",
        defaultModel: "deepseek-chat",
      })
    ).json()) as { id: string }

    const foreignModel = await call("POST", usePath, a.cookie, {
      templateId: tpl.id,
      version: tpl.version,
      model: {
        provider: "openai-compatible",
        model: "deepseek-chat",
        modelConnectionId: bConn.id,
        apiProtocol: "openai-chat",
      },
    })
    expect(foreignModel.status).toBe(400)

    // Own connection model works and canonicalizes apiProtocol from connection.
    const aConn = (await (
      await call("POST", "/api/v1/model-connections", a.cookie, {
        provider: "openai-compatible",
        apiProtocol: "openai-chat",
        label: "A 的连接",
        baseUrl: "http://127.0.0.1:9/v1",
        apiKey: "sk-a-secret-654321",
        defaultModel: "deepseek-chat",
      })
    ).json()) as { id: string }
    const ownConnRes = await call("POST", usePath, a.cookie, {
      templateId: tpl.id,
      version: tpl.version,
      model: {
        provider: "openai-compatible",
        model: "deepseek-chat",
        modelConnectionId: aConn.id,
      },
    })
    expect(ownConnRes.status).toBe(201)
    const createdOwn = (await ownConnRes.json()) as TemplateResult

    // Archive template bot -> subsequent template use creates fresh one (un-deleted bots only are deduplicated).
    expect(
      (await call("DELETE", `/api/v1/agents/${createdOwn.agent.id}`, a.cookie))
        .status,
    ).toBe(200)
    const afterArchive = await call("POST", usePath, a.cookie, {
      templateId: tpl.id,
      version: tpl.version,
      model: {
        provider: "openai-compatible",
        model: "deepseek-chat",
        modelConnectionId: aConn.id,
      },
    })
    expect(afterArchive.status).toBe(201)
    expect(((await afterArchive.json()) as TemplateResult).created).toBe(true)
  })
})

test("MS6-02 persists independent appearance and bounded skills, and rejects foreign avatar binding", async () => {
  const [owner, outsider] = await Promise.all([
    account("Profile owner"),
    account("Profile outsider"),
  ])
  const settings = {
    name: "Profile fixture",
    instructions: "Profile instructions",
    model: {
      provider: "openai",
      model: "gpt-template-test",
      apiProtocol: "openai-chat",
    },
    textStats: false,
    description: "Profile summary",
    skills: [
      {
        name: "Routine",
        description: "Review supplied material",
        body: "Summarize the text input.",
      },
    ],
  }
  const first = await call("POST", "/api/v1/agents", owner.cookie, settings)
  const second = await call("POST", "/api/v1/agents", owner.cookie, settings)
  expect(first.status).toBe(201)
  expect(second.status).toBe(201)
  const a = agentRecordSchema.parse(await first.json())
  const b = agentRecordSchema.parse(await second.json())
  expect([a.avatar, a.color]).not.toEqual([b.avatar, b.color])
  expect(a.description).toBe(settings.description)
  expect(a.skills).toEqual(settings.skills)
  const [avatar] =
    await sql`insert into flockai.attachments (uploader_actor_id,object_key,file_name,declared_mime,declared_size,purpose,state,mime_type,size_bytes,completed_at) values (${owner.actorId},${crypto.randomUUID()},'avatar.png','image/png',32,'avatar','ready','image/png',32,now()) returning id`
  const avatarId = must(avatar).id
  expect(
    (
      await call("POST", "/api/v1/agents", outsider.cookie, {
        ...settings,
        avatarAttachmentId: avatarId,
      })
    ).status,
  ).toBe(400)
  expect(
    (
      await call("PATCH", `/api/v1/agents/${a.id}`, owner.cookie, {
        ...settings,
        avatarAttachmentId: avatarId,
        skills: [],
      })
    ).status,
  ).toBe(200)
  const updated = agentRecordSchema.parse(
    await (await call("GET", `/api/v1/agents/${a.id}`, owner.cookie)).json(),
  )
  expect(updated.avatarAttachmentId).toBe(avatarId)
  expect(updated.skills).toEqual([])
  const candidates = await listOrphanAttachments(
    db,
    new Date(Date.now() + 60_000),
    1000,
    [avatarId],
  )
  expect(candidates.some(({ id }) => id === avatarId)).toBe(false)
  expect(
    (await call("PATCH", `/api/v1/agents/${a.id}`, outsider.cookie, settings))
      .status,
  ).toBe(404)
  expect(
    (
      await call("POST", "/api/v1/agents", owner.cookie, {
        ...settings,
        skills: Array(4).fill(settings.skills[0]),
      })
    ).status,
  ).toBe(400)
  const [grants] =
    await sql`select count(*)::int as amount from flockai.agent_tool_permissions where agent_id = ${a.id}`
  expect(grants?.amount).toBe(0)
})
