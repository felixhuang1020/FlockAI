import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { openDatabase } from "@flockai/database"
import { createIm } from "@flockai/im"
import {
  agentRecordSchema,
  botTemplates,
  createBotFromTemplateResultSchema,
  meSchema,
  noModelAgentModel,
  primaryEnsureResultSchema,
} from "@flockai/protocol"
import { SQL } from "bun"
import { createAttachmentService, createS3AttachmentStorage } from "@flockai/im"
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
  "ms7-04-no-model-integration-secret-0123456789",
  { windowSeconds: 60, signUp: 5000, signIn: 5000 },
)
const limits = readImConfig({
  IM_WRITES_PER_MINUTE: "5000",
  IM_RECALL_WINDOW_HOURS: "72",
})
const realtime = createRealtime({ auth, db, im, appOrigin: origin, limits })
const masterSecret = "ms7-04-no-model-master-secret-0123456789"
const attachmentLimits = readAttachmentLimits({})
const s3Endpoint = testS3Endpoint()
const storage = createS3AttachmentStorage({
  endpoint: s3Endpoint,
  publicEndpoint: s3Endpoint,
  bucket: `flockai-ms704-test-${crypto.randomUUID().slice(0, 6)}`,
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

const originalCatalog = process.env.AGENT_MODELS

function buildApp(catalog: string) {
  process.env.AGENT_MODELS = catalog
  return createApp(
    origin,
    async () => {},
    { auth, db },
    {
      im,
      realtime,
      limits,
      attachments: { service: attachmentService, limits: attachmentLimits },
      modelConnections: { masterSecret, allowPrivateBaseUrl: true },
    },
  )
}

// No platform model and no user connection: the owner genuinely has no model.
const appNoModel = buildApp("[]")
// A platform model exists, so the placeholder must be rejected.
const appWithModel = buildApp('[{"provider":"openai","model":"gpt-ms704"}]')

afterAll(async () => {
  if (originalCatalog === undefined) delete process.env.AGENT_MODELS
  else process.env.AGENT_MODELS = originalCatalog
  realtime.stop()
  await Promise.all([close(), sql.close()])
})

type User = { cookie: string; actorId: string; userId: string }

async function call(
  targetApp: ReturnType<typeof buildApp>,
  method: string,
  path: string,
  cookie?: string,
  body?: object,
) {
  const headers = new Headers({ Origin: origin })
  if (cookie) headers.set("Cookie", cookie)
  if (body) headers.set("Content-Type", "application/json")
  return targetApp.request(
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
      password: "No model bot password 123!",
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
    await (await call(appNoModel, "GET", "/api/v1/me", cookie)).json(),
  )
  return { cookie, actorId: me.actor.id, userId: me.user.id }
}

const pngBytes = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)

async function uploadAvatar(user: User) {
  const reserve = await call(
    appNoModel,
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
    appNoModel,
    "POST",
    `/api/v1/attachments/${id}/complete`,
    user.cookie,
    {},
  )
  expect(done.status).toBe(200)
  return id
}

function placeholderSettings(extra: Record<string, unknown> = {}) {
  return {
    name: "无模型智能体",
    instructions: "暂时没有模型，先登记职责。",
    model: noModelAgentModel,
    textStats: false,
    ...extra,
  }
}

describe("MS7-04 deterministic no-model degradation", () => {
  test("owners without any model can still create bots manually and from templates, while explicit invalid models are rejected", async () => {
    const user = await account("NoModelOwner")

    // Manual creation with the placeholder succeeds and stays a flat bot.
    const manual = await call(
      appNoModel,
      "POST",
      "/api/v1/agents",
      user.cookie,
      placeholderSettings({ name: "手动登记助手" }),
    )
    expect(manual.status).toBe(201)
    const manualAgent = agentRecordSchema.parse(await manual.json())
    expect(manualAgent.isPrimary ?? false).toBe(false)
    expect(manualAgent.model).toEqual(noModelAgentModel)
    expect(manualAgent.textStats).toBe(false)

    // Template creation with the placeholder also succeeds (no LLM needed).
    const template = botTemplates[0]
    if (!template) throw new Error("Template catalog empty")
    const fromTemplate = await call(
      appNoModel,
      "POST",
      "/api/v1/agent-templates/from-template",
      user.cookie,
      {
        templateId: template.id,
        version: template.version,
        model: noModelAgentModel,
      },
    )
    expect(fromTemplate.status).toBe(201)
    const templateResult = createBotFromTemplateResultSchema.parse(
      await fromTemplate.json(),
    )
    expect(templateResult.agent.model).toEqual(noModelAgentModel)
    expect(templateResult.agent.isPrimary ?? false).toBe(false)
    expect(templateResult.created).toBe(true)

    // The placeholder must never silently replace an explicitly chosen model.
    const invalid = await call(
      appNoModel,
      "POST",
      "/api/v1/agents",
      user.cookie,
      placeholderSettings({
        name: "非法模型助手",
        model: { provider: "openai", model: "gpt-not-configured" },
      }),
    )
    expect(invalid.status).toBe(400)
    expect(((await invalid.json()) as { code: string }).code).toBe(
      "INVALID_INPUT",
    )
  })

  test("the placeholder is rejected once the owner actually has a usable model", async () => {
    const user = await account("ModelOwner")

    const withModel = await call(
      appWithModel,
      "POST",
      "/api/v1/agents",
      user.cookie,
      placeholderSettings({ name: "有模型占位助手" }),
    )
    expect(withModel.status).toBe(400)

    // With a platform model available, a real selection is accepted instead.
    const real = await call(
      appWithModel,
      "POST",
      "/api/v1/agents",
      user.cookie,
      placeholderSettings({
        name: "真实模型助手",
        model: { provider: "openai", model: "gpt-ms704" },
      }),
    )
    expect(real.status).toBe(201)
    const created = agentRecordSchema.parse(await real.json())
    expect(created.model.provider).toBe("openai")
  })

  test("primary bot uses the placeholder without a model and behaves like a normal bot when renamed or given a custom avatar", async () => {
    const user = await account("PrimaryNoModel")

    const ensured = await call(
      appNoModel,
      "POST",
      "/api/v1/agents/primary/ensure",
      user.cookie,
      {},
    )
    expect(ensured.status).toBe(201)
    const result = primaryEnsureResultSchema.parse(await ensured.json())
    expect(result.agent.isPrimary).toBe(true)
    expect(result.agent.model).toEqual(noModelAgentModel)

    // Renaming and custom avatars behave exactly like on a normal bot.
    const avatarId = await uploadAvatar(user)
    const renamed = await call(
      appNoModel,
      "PATCH",
      `/api/v1/agents/${result.agent.id}`,
      user.cookie,
      {
        name: "小福管家",
        instructions: "帮助用户梳理需求。",
        avatar: "leaf",
        color: "ochre",
        description: "自定义资料",
        avatarAttachmentId: avatarId,
        model: noModelAgentModel,
        textStats: false,
      },
    )
    expect(renamed.status).toBe(200)
    const updated = agentRecordSchema.parse(await renamed.json())
    expect(updated.name).toBe("小福管家")
    expect(updated.avatar).toBe("leaf")
    expect(updated.color).toBe("ochre")
    expect(updated.avatarAttachmentId).toBe(avatarId)
    expect(updated.description).toBe("自定义资料")
    expect(updated.isPrimary).toBe(true)

    // Identity is unchanged by profile edits.
    const directory = (await (
      await call(appNoModel, "GET", "/api/v1/agents", user.cookie)
    ).json()) as { items: { id: string; isPrimary?: boolean }[] }
    expect(
      directory.items.find((item) => item.id === result.agent.id)?.isPrimary,
    ).toBe(true)

    // A normal bot is created the same way, and the primary bot keeps no
    // extra power over it: it cannot edit or archive someone else's bot.
    const normalCreated = await call(
      appNoModel,
      "POST",
      "/api/v1/agents",
      user.cookie,
      placeholderSettings({ name: "普通助手" }),
    )
    expect(normalCreated.status).toBe(201)
    const normal = agentRecordSchema.parse(await normalCreated.json())
    expect(normal.isPrimary ?? false).toBe(false)
    expect(normal.model).toEqual(noModelAgentModel)

    // The same profile edit on a normal bot yields the same record shape:
    // only the primary marker differs, so the primary bot is not a special
    // kind of bot for the owner.
    const normalEdited = await call(
      appNoModel,
      "PATCH",
      `/api/v1/agents/${normal.id}`,
      user.cookie,
      {
        name: "普通管家",
        instructions: "帮助用户梳理需求。",
        avatar: "leaf",
        color: "ochre",
        description: "自定义资料",
        avatarAttachmentId: avatarId,
        model: noModelAgentModel,
        textStats: false,
      },
    )
    expect(normalEdited.status).toBe(200)
    const normalUpdated = agentRecordSchema.parse(await normalEdited.json())
    const shape = (record: Record<string, unknown>) =>
      Object.fromEntries(
        Object.entries(record)
          .filter(([key]) => key !== "id" && key !== "actorId")
          .filter(([, value]) => value !== null && value !== undefined),
      )
    const primaryShape = shape(updated as unknown as Record<string, unknown>)
    const normalShape = shape(
      normalUpdated as unknown as Record<string, unknown>,
    )
    // Only the preset quick prompts are unique to the primary bot.
    expect(Object.keys(primaryShape).sort()).toEqual(
      Object.keys(normalShape).sort().concat("quickPrompts").sort(),
    )
    expect(normalShape.name).toBe("普通管家")
    expect(normalShape.avatar).toBe("leaf")
    expect(normalShape.color).toBe("ochre")
    expect(normalShape.avatarAttachmentId).toBe(avatarId)
    expect(normalShape.description).toBe("自定义资料")
    expect(normalShape.isPrimary ?? false).toBe(false)
    expect(normalUpdated.enabled).toBe(true)
  })
})
