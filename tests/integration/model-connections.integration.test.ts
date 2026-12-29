import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import {
  createAgentDirectory,
  createAgentRunStore,
  createModelConnectionStore,
  openDatabase,
} from "@flockai/database"
import { createIm } from "@flockai/im"
import { agentLimitsSchema, meSchema } from "@flockai/protocol"
import { SQL } from "bun"
import { createApp } from "../../apps/server/src/app"
import { readImConfig } from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { createWorkerModelResolver } from "../../apps/worker/src/resolve-model"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const url = testDatabaseUrl()
const master = "ms6-00-integration-master-secret-0123456789"
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const store = createAgentRunStore(db)
const modelStore = createModelConnectionStore(db)
const im = createIm(db)
const auth = createAuth(
  db,
  origin,
  "m760-connection-integration-secret-not-for-production",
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

const connectionsPath = "/api/v1/model-connections"
const badKey = "sk-wrong-key-0000"

function sseResponse(chunks: string[], contentType = "text/event-stream") {
  return new Response(chunks.join(""), {
    status: 200,
    headers: { "Content-Type": contentType, "Cache-Control": "no-cache" },
  })
}

function sseLine(value: unknown) {
  return `data: ${JSON.stringify(value)}\n\n`
}

function chatStreamBody(model: string) {
  const base = {
    id: "chatcmpl-ms600",
    object: "chat.completion.chunk",
    created: 1700000000,
    model,
  }
  return [
    sseLine({
      ...base,
      choices: [
        {
          index: 0,
          delta: { role: "assistant", content: "模型连接" },
          finish_reason: null,
        },
      ],
    }),
    sseLine({
      ...base,
      choices: [
        { index: 0, delta: { content: "端到端正常" }, finish_reason: null },
      ],
    }),
    sseLine({
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage: { prompt_tokens: 9, completion_tokens: 5, total_tokens: 14 },
    }),
    "data: [DONE]\n\n",
  ]
}

function responsesStreamBody(model: string) {
  return [
    sseLine({
      type: "response.created",
      response: { id: "resp_ms600", created_at: 1700000000, model },
    }),
    sseLine({
      type: "response.output_item.added",
      output_index: 0,
      item: { type: "message", id: "msg_1" },
    }),
    sseLine({
      type: "response.output_text.delta",
      item_id: "msg_1",
      output_index: 0,
      delta: "模型连接",
    }),
    sseLine({
      type: "response.output_text.delta",
      item_id: "msg_1",
      output_index: 0,
      delta: "端到端正常",
    }),
    sseLine({
      type: "response.completed",
      response: {
        id: "resp_ms600",
        created_at: 1700000000,
        model,
        status: "completed",
        usage: { input_tokens: 9, output_tokens: 5, total_tokens: 14 },
      },
    }),
  ]
}

function anthropicStreamBody(model: string) {
  const event = (name: string, value: unknown) =>
    `event: ${name}\ndata: ${JSON.stringify(value)}\n\n`
  return [
    event("message_start", {
      type: "message_start",
      message: {
        id: "msg_ms600",
        type: "message",
        role: "assistant",
        model,
        content: [],
        usage: { input_tokens: 9, output_tokens: 1 },
      },
    }),
    event("content_block_start", {
      type: "content_block_start",
      index: 0,
      content_block: { type: "text", text: "" },
    }),
    event("content_block_delta", {
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: "模型连接" },
    }),
    event("content_block_delta", {
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: "端到端正常" },
    }),
    event("content_block_stop", { type: "content_block_stop", index: 0 }),
    event("message_delta", {
      type: "message_delta",
      delta: { stop_reason: "end_turn", stop_sequence: null },
      usage: { output_tokens: 5 },
    }),
    event("message_stop", { type: "message_stop" }),
  ]
}

let failModelsList = false
const stubCalls: {
  method: string
  path: string
  authorization: string | null
  apiKeyHeader: string | null
}[] = []

const stub = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const url = new URL(req.url)
    const body: Record<string, unknown> =
      req.method === "POST"
        ? ((await req.json().catch(() => ({}))) as Record<string, unknown>)
        : {}
    stubCalls.push({
      method: req.method,
      path: url.pathname,
      authorization: req.headers.get("authorization"),
      apiKeyHeader: req.headers.get("x-api-key"),
    })
    const badAuth =
      req.headers.get("authorization") === `Bearer ${badKey}` ||
      req.headers.get("x-api-key") === badKey
    if (badAuth)
      return Response.json(
        {
          error: { message: "Invalid API key", type: "invalid_request_error" },
        },
        { status: 401 },
      )

    if (req.method === "GET" && url.pathname.endsWith("/models")) {
      if (failModelsList)
        return Response.json(
          { error: { message: "Not found" } },
          { status: 404 },
        )
      return Response.json({
        data: [
          { id: "stub-chat-model", object: "model" },
          { id: "claude-stub", type: "model" },
        ],
      })
    }

    if (url.pathname === "/v1/chat/completions") {
      const model = String(body.model ?? "stub-chat-model")
      if (body.stream === true) return sseResponse(chatStreamBody(model))
      return Response.json({
        id: "chat_probe",
        object: "chat.completion",
        created: 1700000000,
        model,
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "探针通过" },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 },
      })
    }

    if (url.pathname === "/v1/responses") {
      const model = String(body.model ?? "stub-responses-model")
      if (body.stream === true) return sseResponse(responsesStreamBody(model))
      return Response.json({
        id: "resp_probe",
        object: "response",
        created_at: 1700000000,
        status: "completed",
        model,
        output: [
          {
            id: "msg_probe",
            type: "message",
            status: "completed",
            role: "assistant",
            content: [
              { type: "output_text", text: "探针通过", annotations: [] },
            ],
          },
        ],
        usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 },
      })
    }

    if (url.pathname === "/v1/messages") {
      const model = String(body.model ?? "claude-stub")
      if (body.stream === true) return sseResponse(anthropicStreamBody(model))
      return Response.json({
        id: "msg_probe",
        type: "message",
        role: "assistant",
        model,
        content: [{ type: "text", text: "探针通过" }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 3, output_tokens: 2 },
      })
    }

    return Response.json(
      { error: { message: "Unknown path" } },
      { status: 404 },
    )
  },
})
const stubOrigin = `http://127.0.0.1:${stub.port}`

function makeApp(options: {
  masterSecret?: string
  allowPrivateBaseUrl: boolean
}) {
  return createApp(
    origin,
    async () => {},
    { auth, db },
    {
      im,
      realtime,
      limits,
      modelConnections: {
        masterSecret: options.masterSecret,
        allowPrivateBaseUrl: options.allowPrivateBaseUrl,
      },
    },
  )
}

const app = makeApp({ masterSecret: master, allowPrivateBaseUrl: true })
const appStrict = makeApp({
  masterSecret: master,
  allowPrivateBaseUrl: false,
})
const appNoSecret = makeApp({
  masterSecret: "",
  allowPrivateBaseUrl: true,
})

const worker = createAgentWorker({
  store,
  redisUrl: process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56381",
  limits: agentLimitsSchema.parse({ timeoutMs: 20_000 }),
  resolveModel: createWorkerModelResolver({
    db,
    masterSecret: master,
    allowPrivateBaseUrl: true,
    env: { AGENT_MODELS: "[]" },
  }),
  prefix: `flockai-ms600-test-${crypto.randomUUID()}`,
})

beforeAll(async () => {
  await worker.ready()
})

afterAll(
  async () => {
    await worker.close()
    realtime.stop()
    stub.stop(true)
    await Promise.all([close(), sql.close()])
  },
  { timeout: 30_000 },
)

type User = { cookie: string; actorId: string; userId: string }

function call(
  appInstance: typeof app,
  method: string,
  path: string,
  cookie?: string,
  body?: object,
) {
  const headers = new Headers({ Origin: origin })
  if (cookie) headers.set("Cookie", cookie)
  if (body) headers.set("Content-Type", "application/json")
  return appInstance.request(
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

async function account(label: string): Promise<User> {
  const response = await auth.api.signUpEmail({
    body: {
      name: label,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Model connection password 123!",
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
    await (await call(app, "GET", "/api/v1/me", cookie)).json(),
  )
  return { cookie, actorId: me.actor.id, userId: me.user.id }
}

async function untilView(runId: string, actorId: string) {
  const deadline = Date.now() + 15_000
  for (;;) {
    const view = await store.view(runId, actorId)
    if (view && ["completed", "failed", "cancelled"].includes(view.state))
      return view
    if (Date.now() > deadline)
      throw new Error(`Run timed out in state ${view?.state}`)
    await Bun.sleep(40)
  }
}

describe("MS6-00 model connections and BYOK three-protocol execution", () => {
  test("CRUD encrypts key at rest, returns only masked last4 and keeps key working after label-only edit", async () => {
    const user = await account("ConnOwner")
    const plainKey = "sk-synthetic-deep-key-AbCd987654321"
    const createRes = await call(app, "POST", connectionsPath, user.cookie, {
      provider: "openai-compatible",
      apiProtocol: "openai-chat",
      label: "我的兼容连接",
      baseUrl: `${stubOrigin}/v1/`,
      apiKey: plainKey,
      defaultModel: "stub-chat-model",
    })
    const rawText = await createRes.text()
    expect(createRes.status).toBe(201)
    expect(rawText).not.toContain(plainKey)
    const item = JSON.parse(rawText) as {
      id: string
      keyLast4: string
      hasKey: boolean
      baseUrl: string
      label: string
    }
    expect(item.keyLast4).toBe(plainKey.slice(-4))
    expect(item.hasKey).toBe(true)
    expect(item.baseUrl).toBe(`${stubOrigin}/v1`)

    const rows = await sql`
      select key_ciphertext, key_iv, key_auth_tag, key_last4
      from flockai.model_connections where id = ${item.id}
    `
    expect(rows.length).toBe(1)
    expect(JSON.stringify(rows)).not.toContain(plainKey)

    const patchRes = await call(
      app,
      "PATCH",
      `${connectionsPath}/${item.id}`,
      user.cookie,
      { label: "改名后的连接" },
    )
    expect(patchRes.status).toBe(200)
    expect(((await patchRes.json()) as { keyLast4: string }).keyLast4).toBe(
      plainKey.slice(-4),
    )

    stubCalls.length = 0
    const testRes = await call(
      app,
      "POST",
      `${connectionsPath}/test`,
      user.cookie,
      {
        provider: "openai-compatible",
        apiProtocol: "openai-chat",
        baseUrl: `${stubOrigin}/v1`,
        defaultModel: "stub-chat-model",
        connectionId: item.id,
      },
    )
    expect(testRes.status).toBe(200)
    const tested = (await testRes.json()) as {
      ok: boolean
      method: string
      models: string[]
    }
    expect(tested.ok).toBe(true)
    expect(tested.models).toContain("stub-chat-model")
    const listCall = must(stubCalls.find((entry) => entry.method === "GET"))
    expect(listCall.authorization).toBe(`Bearer ${plainKey}`)
  })

  test("IDOR, protocol mismatch, SSRF guards, master secret guard and Chinese error codes", async () => {
    const a = await account("IdorA")
    const b = await account("IdorB")
    const created = (await (
      await call(app, "POST", connectionsPath, a.cookie, {
        provider: "openai",
        apiProtocol: "openai-responses",
        label: "A 的私有连接",
        baseUrl: `${stubOrigin}/v1`,
        apiKey: "sk-owner-a-secret-112233",
        defaultModel: "stub-responses-model",
      })
    ).json()) as { id: string }

    expect(
      (
        await call(app, "PATCH", `${connectionsPath}/${created.id}`, b.cookie, {
          label: "劫持",
        })
      ).status,
    ).toBe(404)
    expect(
      (await call(app, "DELETE", `${connectionsPath}/${created.id}`, b.cookie))
        .status,
    ).toBe(404)

    const foreignBot = await call(app, "POST", "/api/v1/agents", b.cookie, {
      name: "越权尝试",
      instructions: "尝试使用他人连接",
      avatar: "orbit",
      textStats: false,
      model: {
        provider: "openai",
        model: "stub-responses-model",
        modelConnectionId: created.id,
        apiProtocol: "openai-responses",
      },
    })
    expect(foreignBot.status).toBe(400)

    const bDir = (await (
      await call(app, "GET", "/api/v1/agents", b.cookie)
    ).json()) as { connections?: { id: string }[] }
    expect(bDir.connections?.some((entry) => entry.id === created.id)).toBe(
      false,
    )

    const badCombo = await call(app, "POST", connectionsPath, a.cookie, {
      provider: "anthropic",
      apiProtocol: "openai-chat",
      label: "错误协议",
      baseUrl: `${stubOrigin}/v1`,
      apiKey: "sk-x-1234",
      defaultModel: "claude-stub",
    })
    expect(badCombo.status).toBe(400)
    expect(((await badCombo.json()) as { code: string }).code).toBe(
      "INVALID_INPUT",
    )

    for (const target of [
      await call(app, "POST", connectionsPath, a.cookie, {
        provider: "openai",
        apiProtocol: "openai-responses",
        label: "元数据",
        baseUrl: "https://169.254.169.254/latest",
        apiKey: "sk-x-1234",
        defaultModel: "m",
      }),
      await call(appStrict, "POST", connectionsPath, a.cookie, {
        provider: "openai",
        apiProtocol: "openai-chat",
        label: "私网无开关",
        baseUrl: `${stubOrigin}/v1`,
        apiKey: "sk-x-1234",
        defaultModel: "m",
      }),
    ]) {
      expect(target.status).toBe(400)
      expect(((await target.json()) as { code: string }).code).toBe(
        "MODEL_BASE_URL_FORBIDDEN",
      )
    }

    const noSecret = await call(
      appNoSecret,
      "POST",
      connectionsPath,
      a.cookie,
      {
        provider: "openai",
        apiProtocol: "openai-chat",
        label: "无主密钥",
        baseUrl: "https://api.openai.com/v1",
        apiKey: "sk-x-1234",
        defaultModel: "gpt-test",
      },
    )
    expect(noSecret.status).toBe(503)
    expect(((await noSecret.json()) as { code: string }).code).toBe(
      "MODEL_CREDENTIALS_SECRET_MISSING",
    )

    const badKeyTest = await call(
      app,
      "POST",
      `${connectionsPath}/test`,
      a.cookie,
      {
        provider: "openai",
        apiProtocol: "openai-chat",
        baseUrl: `${stubOrigin}/v1`,
        apiKey: badKey,
        defaultModel: "stub-chat-model",
      },
    )
    expect(badKeyTest.status).toBe(400)
    expect(((await badKeyTest.json()) as { code: string }).code).toBe(
      "MODEL_KEY_INVALID",
    )

    failModelsList = true
    stubCalls.length = 0
    try {
      const rTest = await call(
        app,
        "POST",
        `${connectionsPath}/test`,
        a.cookie,
        {
          provider: "openai",
          apiProtocol: "openai-responses",
          baseUrl: `${stubOrigin}/v1`,
          apiKey: "sk-probe-key",
          defaultModel: "stub-responses-model",
        },
      )
      expect(rTest.status).toBe(200)
      expect(((await rTest.json()) as { method: string }).method).toBe("probe")
      expect(
        stubCalls.some(
          (entry) => entry.method === "POST" && entry.path === "/v1/responses",
        ),
      ).toBe(true)

      const aTest = await call(
        app,
        "POST",
        `${connectionsPath}/test`,
        a.cookie,
        {
          provider: "anthropic",
          apiProtocol: "anthropic-messages",
          baseUrl: `${stubOrigin}/v1`,
          apiKey: "sk-probe-key",
          defaultModel: "claude-stub",
        },
      )
      expect(aTest.status).toBe(200)
      const anthropicCall = must(
        stubCalls.find(
          (entry) => entry.method === "POST" && entry.path === "/v1/messages",
        ),
      )
      expect(anthropicCall.apiKeyHeader).toBe("sk-probe-key")
    } finally {
      failModelsList = false
    }
  })

  test("Worker resolves three BYOK protocols to real stream paths and never leaks key into run snapshots; disabled or foreign connections fail safely", async () => {
    const owner = await account("ByokRunner")
    const foreign = await account("ForeignRunner")

    const cases = [
      {
        provider: "openai",
        apiProtocol: "openai-responses",
        label: "Responses 连接",
        modelName: "stub-responses-model",
        expectedPath: "/v1/responses",
        key: "sk-resp-key-11111111",
        expectHeader: "authorization" as const,
        expectValue: "Bearer sk-resp-key-11111111",
      },
      {
        provider: "openai-compatible",
        apiProtocol: "openai-chat",
        label: "Chat 兼容连接",
        modelName: "stub-chat-model",
        expectedPath: "/v1/chat/completions",
        key: "sk-chat-key-22222222",
        expectHeader: "authorization" as const,
        expectValue: "Bearer sk-chat-key-22222222",
      },
      {
        provider: "anthropic",
        apiProtocol: "anthropic-messages",
        label: "Messages 连接",
        modelName: "claude-stub",
        expectedPath: "/v1/messages",
        key: "sk-ant-key-33333333",
        expectHeader: "apiKeyHeader" as const,
        expectValue: "sk-ant-key-33333333",
      },
    ]

    for (const spec of cases) {
      const connRes = await call(app, "POST", connectionsPath, owner.cookie, {
        provider: spec.provider,
        apiProtocol: spec.apiProtocol,
        label: spec.label,
        baseUrl: `${stubOrigin}/v1`,
        apiKey: spec.key,
        defaultModel: spec.modelName,
      })
      expect(connRes.status).toBe(201)
      const conn = (await connRes.json()) as { id: string }

      const botRes = await call(app, "POST", "/api/v1/agents", owner.cookie, {
        name: `${spec.label}助手`,
        instructions: "直接回答当前私聊问题。",
        avatar: "orbit",
        textStats: false,
        model: {
          provider: spec.provider,
          model: spec.modelName,
          modelConnectionId: conn.id,
          apiProtocol: spec.apiProtocol,
        },
      })
      expect(botRes.status).toBe(201)
      const bot = (await botRes.json()) as { id: string; actorId: string }
      const chat = await im.startDirect(owner.actorId, bot.actorId)
      if (!chat) throw new Error("Expected direct chat with BYOK agent")
      const sent = await im.send(chat.id, owner.actorId, {
        clientMessageId: crypto.randomUUID(),
        text: `请通过 ${spec.apiProtocol} 回复`,
      })
      if (sent.status !== "ok") throw new Error("Trigger message failed")
      const run = await store.submit({
        agentId: bot.id,
        actorId: owner.actorId,
        conversationId: chat.id,
        triggerMessageId: sent.message.id,
      })
      if (!run) throw new Error("Expected run to be queued")

      stubCalls.length = 0
      const settled = await untilView(run.id, owner.actorId)
      if (settled.state !== "completed")
        throw new Error(
          `Run failed for ${spec.apiProtocol}: error=${settled.error} calls=${JSON.stringify(
            stubCalls.map((c) => ({
              method: c.method,
              path: c.path,
              auth: c.authorization ? "bearer-set" : null,
              keyHeader: c.apiKeyHeader ? "key-set" : null,
            })),
          )}`,
        )
      expect(settled.state).toBe("completed")
      expect(settled.output).toBe("模型连接端到端正常")

      const callEntry = must(
        stubCalls.find(
          (entry) =>
            entry.method === "POST" && entry.path === spec.expectedPath,
        ),
      )
      expect(callEntry[spec.expectHeader]).toBe(spec.expectValue)

      const snapshotRows = await sql`
        select configuration from flockai.agent_runs where id = ${run.id}
      `
      const snapshotRaw = JSON.stringify(snapshotRows)
      expect(snapshotRaw).toContain(conn.id)
      expect(snapshotRaw).not.toContain(spec.key)
      expect(snapshotRaw).not.toContain("keyCiphertext")

      if (spec.apiProtocol === "openai-chat") {
        // Executing with an agent owned by another user must fail ownership check at load time.
        const foreignBot = await createAgentDirectory(db).create(
          foreign.userId,
          {
            name: "他人智能体",
            instructions: "用于验证跨归属解密拒绝",
            model: { provider: "openai", model: "gpt-placeholder" },
            avatar: "orbit",
            textStats: false,
          },
        )
        if (!foreignBot) throw new Error("Expected foreign bot creation")
        await expect(
          modelStore.loadDecryptedForAgent(foreignBot.id, conn.id, master),
        ).rejects.toMatchObject({ code: "MODEL_CONNECTION_UNAVAILABLE" })

        // Disabling the connection makes subsequent runs fail with explicit connection error code.
        const disableRes = await call(
          app,
          "PATCH",
          `${connectionsPath}/${conn.id}`,
          owner.cookie,
          { enabled: false },
        )
        expect(disableRes.status).toBe(200)

        const secondMsg = await im.send(chat.id, owner.actorId, {
          clientMessageId: crypto.randomUUID(),
          text: "再次触发但连接已停用",
        })
        if (secondMsg.status !== "ok") throw new Error("Second send failed")
        const secondRun = await store.submit({
          agentId: bot.id,
          actorId: owner.actorId,
          conversationId: chat.id,
          triggerMessageId: secondMsg.message.id,
        })
        if (!secondRun) throw new Error("Second run should queue")
        const failedView = await untilView(secondRun.id, owner.actorId)
        expect(failedView.state).toBe("failed")
        expect(failedView.error).toBe("MODEL_CONNECTION_UNAVAILABLE")

        // Re-enable and delete protection while an enabled bot references it.
        expect(
          (
            await call(
              app,
              "DELETE",
              `${connectionsPath}/${conn.id}`,
              owner.cookie,
            )
          ).status,
        ).toBe(409)
        await call(
          app,
          "PATCH",
          `${connectionsPath}/${conn.id}`,
          owner.cookie,
          { enabled: true },
        )
      }
    }
  }, 60_000)

  test("delete is blocked while referenced by an enabled bot and allowed after archiving the bot", async () => {
    const user = await account("DeleteOwner")
    const conn = (await (
      await call(app, "POST", connectionsPath, user.cookie, {
        provider: "openai",
        apiProtocol: "openai-responses",
        label: "删除测试连接",
        baseUrl: `${stubOrigin}/v1`,
        apiKey: "sk-delete-test-key-778899",
        defaultModel: "stub-responses-model",
      })
    ).json()) as { id: string }
    const botRes = await call(app, "POST", "/api/v1/agents", user.cookie, {
      name: "引用连接的助手",
      instructions: "测试删除保护",
      avatar: "spark",
      textStats: false,
      model: {
        provider: "openai",
        model: "stub-responses-model",
        modelConnectionId: conn.id,
        apiProtocol: "openai-responses",
      },
    })
    expect(botRes.status).toBe(201)
    const bot = (await botRes.json()) as { id: string }

    const blocked = await call(
      app,
      "DELETE",
      `${connectionsPath}/${conn.id}`,
      user.cookie,
    )
    expect(blocked.status).toBe(409)
    expect(((await blocked.json()) as { code: string }).code).toBe(
      "MODEL_CONNECTION_IN_USE",
    )

    expect(
      (await call(app, "DELETE", `/api/v1/agents/${bot.id}`, user.cookie))
        .status,
    ).toBe(200)
    const deleted = await call(
      app,
      "DELETE",
      `${connectionsPath}/${conn.id}`,
      user.cookie,
    )
    expect(deleted.status).toBe(200)

    const testDeleted = await call(
      app,
      "POST",
      `${connectionsPath}/test`,
      user.cookie,
      {
        provider: "openai",
        apiProtocol: "openai-responses",
        baseUrl: `${stubOrigin}/v1`,
        defaultModel: "stub-responses-model",
        connectionId: conn.id,
      },
    )
    expect(testDeleted.status).toBe(404)
    expect(((await testDeleted.json()) as { code: string }).code).toBe(
      "MODEL_CONNECTION_NOT_FOUND",
    )
  })
})
