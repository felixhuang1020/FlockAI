import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { createAgentRunStore, openDatabase } from "@flockai/database"
import { createIm } from "@flockai/im"
import {
  agentLimitsSchema,
  botTemplateListSchema,
  botTemplates,
  findBotTemplate,
  meSchema,
} from "@flockai/protocol"
import { SQL } from "bun"
import { createApp } from "../../apps/server/src/app"
import { readImConfig } from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { createWorkerModelResolver } from "../../apps/worker/src/resolve-model"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { modelConnectionErrorMessage } from "../../apps/web/src/lib/i18n/zh-cn"
import { zhCNData } from "../../apps/web/src/lib/i18n/zh-cn-data"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const masterSecret = "ms6-07-audit-master-secret-abcdef0123456789"
const url = testDatabaseUrl()
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const im = createIm(db)
const store = createAgentRunStore(db)
const auth = createAuth(
  db,
  origin,
  "ms6-07-audit-integration-secret-not-for-production-123",
  { windowSeconds: 60, signUp: 5000, signIn: 5000 },
  { "/change-password": { window: 60, max: 5000 } },
)
const limits = readImConfig({
  IM_WRITES_PER_MINUTE: "5000",
  IM_RECALL_WINDOW_HOURS: "72",
})
const realtime = createRealtime({ auth, db, im, appOrigin: origin, limits })

const originalCatalog = process.env.AGENT_MODELS
process.env.AGENT_MODELS =
  '[{"provider":"openai","model":"gpt-ms607-tpl","apiProtocol":"openai-chat"}]'

function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error("Expected value")
  return v
}

function sseLine(value: unknown) {
  return `data: ${JSON.stringify(value)}\n\n`
}

function nonStreamBody(path: string) {
  const model = "stub-model"
  if (path.endsWith("/chat/completions"))
    return Response.json({
      id: "chat_probe",
      object: "chat.completion",
      created: 1700000000,
      model,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: "ok" },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 },
    })
  if (path.endsWith("/responses"))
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
          content: [{ type: "output_text", text: "ok", annotations: [] }],
        },
      ],
      usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 },
    })
  return Response.json({
    id: "msg_probe",
    type: "message",
    role: "assistant",
    model: "claude-stub",
    content: [{ type: "text", text: "ok" }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 3, output_tokens: 2 },
  })
}

let modelsStatus: "ok" | number = "ok"
let probeStatus: number | null = null
const stubCalls: {
  method: string
  path: string
  authorization: string | null
  apiKeyHeader: string | null
  anthropicVersion: string | null
}[] = []

const stub = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const url = new URL(req.url)
    if (req.method === "POST") await req.json().catch(() => ({}))
    stubCalls.push({
      method: req.method,
      path: url.pathname,
      authorization: req.headers.get("authorization"),
      apiKeyHeader: req.headers.get("x-api-key"),
      anthropicVersion: req.headers.get("anthropic-version"),
    })
    if (req.method === "GET" && url.pathname.endsWith("/models")) {
      if (typeof modelsStatus === "number")
        return Response.json(
          { error: { message: "models fail" } },
          { status: modelsStatus },
        )
      return Response.json({
        data: [{ id: "stub-model-1" }, { id: "stub-model-2" }],
      })
    }
    if (req.method === "POST") {
      if (probeStatus !== null)
        return Response.json(
          { error: { message: "probe fail" } },
          { status: probeStatus },
        )
      return nonStreamBody(url.pathname)
    }
    return Response.json({ error: { message: "not found" } }, { status: 404 })
  },
})
const stubOrigin = `http://127.0.0.1:${stub.port}`

// Trap platform server: must receive ZERO calls when a deleted modelConnectionId is used.
let trapCalls = 0
const trap = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch() {
    trapCalls++
    const body = [
      sseLine({ choices: [{ index: 0, delta: { content: "trap" } }] }),
      "data: [DONE]\n\n",
    ].join("")
    return new Response(body, {
      headers: { "Content-Type": "text/event-stream" },
    })
  },
})
const trapOrigin = `http://127.0.0.1:${trap.port}`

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
      modelConnections: options,
    },
  )
}

const app = makeApp({ masterSecret, allowPrivateBaseUrl: true })
const appStrict = makeApp({ masterSecret, allowPrivateBaseUrl: false })
const appNoSecret = makeApp({ masterSecret: "", allowPrivateBaseUrl: true })

const worker = createAgentWorker({
  store,
  redisUrl: process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56381",
  limits: agentLimitsSchema.parse({ timeoutMs: 20_000 }),
  resolveModel: createWorkerModelResolver({
    db,
    masterSecret,
    allowPrivateBaseUrl: true,
    env: {
      AGENT_MODELS: JSON.stringify([
        {
          provider: "openai-compatible",
          model: "m-shared",
          apiProtocol: "openai-chat",
          baseUrl: `${trapOrigin}/v1`,
        },
      ]),
      OPENAI_COMPATIBLE_API_KEY: "platform-trap-key-should-never-be-used",
    },
  }),
  prefix: `flockai-ms607-audit-${crypto.randomUUID()}`,
})

afterAll(
  async () => {
    await worker.close().catch(() => undefined)
    if (originalCatalog === undefined) delete process.env.AGENT_MODELS
    else process.env.AGENT_MODELS = originalCatalog
    realtime.stop()
    stub.stop(true)
    trap.stop(true)
    await Promise.all([close(), sql.close()])
  },
  { timeout: 30_000 },
)

function call(
  targetApp: ReturnType<typeof makeApp>,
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

async function account(name: string) {
  const response = await auth.api.signUpEmail({
    body: {
      name,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Ms607 password 123!",
    },
    asResponse: true,
  })
  expect(response.status).toBe(200)
  const cookie =
    must(
      response.headers.getSetCookie().find((v) => v.includes("session_token=")),
    ).split(";")[0] ?? ""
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
    if (Date.now() > deadline) throw new Error(`Run timed out (${view?.state})`)
    await Bun.sleep(40)
  }
}

const connectionsPath = "/api/v1/model-connections"

describe("MS6-07 M7.6 closure audit tests", () => {
  test("ciphertext/IV/authTag stored encrypted with random IV and never appear in any API response text", async () => {
    const user = await account("CipherAuditUser")
    const plainKey = "sk-cipher-audit-key-99887766"
    const texts: string[] = []
    const ids: string[] = []
    for (let i = 0; i < 2; i++) {
      const res = await call(app, "POST", connectionsPath, user.cookie, {
        provider: "openai-compatible",
        apiProtocol: "openai-chat",
        label: `密文审计连接${i}`,
        baseUrl: `${stubOrigin}/v1`,
        apiKey: plainKey,
        defaultModel: "stub-model-1",
      })
      expect(res.status).toBe(201)
      const raw = await res.text()
      texts.push(raw)
      const item = JSON.parse(raw) as { id: string; keyLast4: string }
      ids.push(item.id)
      expect(item.keyLast4).toBe("7766")
    }
    const patchRes = await call(
      app,
      "PATCH",
      `${connectionsPath}/${must(ids[0])}`,
      user.cookie,
      {
        label: "改名审计",
      },
    )
    expect(patchRes.status).toBe(200)
    texts.push(await patchRes.text())

    const listRes = await call(app, "GET", connectionsPath, user.cookie)
    expect(listRes.status).toBe(200)
    texts.push(await listRes.text())

    const testRes = await call(
      app,
      "POST",
      `${connectionsPath}/test`,
      user.cookie,
      {
        provider: "openai-compatible",
        apiProtocol: "openai-chat",
        baseUrl: `${stubOrigin}/v1`,
        defaultModel: "stub-model-1",
        connectionId: must(ids[0]),
      },
    )
    expect(testRes.status).toBe(200)
    texts.push(await testRes.text())

    const rows = await sql`
      select id, key_ciphertext, key_iv, key_auth_tag
      from flockai.model_connections where id in (${must(ids[0])}, ${must(ids[1])})
    `
    expect(rows.length).toBe(2)
    const r1 = must(rows.find((r: { id: string }) => r.id === ids[0]))
    const r2 = must(rows.find((r: { id: string }) => r.id === ids[1]))
    expect(r1.key_iv).not.toBe(r2.key_iv)
    expect(r1.key_ciphertext).not.toBe(r2.key_ciphertext)
    const forbiddenSecrets = [
      plainKey,
      r1.key_ciphertext,
      r1.key_iv,
      r1.key_auth_tag,
      r2.key_ciphertext,
      r2.key_iv,
      r2.key_auth_tag,
    ]
    for (const text of texts)
      for (const secret of forbiddenSecrets)
        expect(text.includes(secret)).toBe(false)
  })

  test("no master secret writes zero rows; SSRF guards hold; three-protocol /models and probe branches and error codes map to specific Chinese text", async () => {
    await worker.ready()
    const user = await account("AuditConnUser")
    const before =
      await sql`select count(*)::int as n from flockai.model_connections`
    const noSecretRes = await call(
      appNoSecret,
      "POST",
      connectionsPath,
      user.cookie,
      {
        provider: "openai-compatible",
        apiProtocol: "openai-chat",
        label: "无主密钥不落库",
        baseUrl: `${stubOrigin}/v1`,
        apiKey: "sk-should-not-persist",
        defaultModel: "stub-model-1",
      },
    )
    expect(noSecretRes.status).toBe(503)
    expect(((await noSecretRes.json()) as { code: string }).code).toBe(
      "MODEL_CREDENTIALS_SECRET_MISSING",
    )
    const after =
      await sql`select count(*)::int as n from flockai.model_connections`
    expect(after[0].n).toBe(before[0].n)

    // Metadata address always rejected even when private HTTP allowed.
    const metaRes = await call(
      app,
      "POST",
      `${connectionsPath}/test`,
      user.cookie,
      {
        provider: "openai",
        apiProtocol: "openai-chat",
        baseUrl: "https://169.254.169.254/latest",
        apiKey: "sk-x",
        defaultModel: "m",
      },
    )
    expect(metaRes.status).toBe(400)
    expect(((await metaRes.json()) as { code: string }).code).toBe(
      "MODEL_BASE_URL_FORBIDDEN",
    )
    expect(modelConnectionErrorMessage("MODEL_BASE_URL_FORBIDDEN")).toBe(
      zhCNData.models.errors.MODEL_BASE_URL_FORBIDDEN,
    )

    // Private URL rejected without allowPrivateBaseUrl flag and allowed with flag on /test.
    const privateBlocked = await call(
      appStrict,
      "POST",
      `${connectionsPath}/test`,
      user.cookie,
      {
        provider: "openai-compatible",
        apiProtocol: "openai-chat",
        baseUrl: `${stubOrigin}/v1`,
        apiKey: "sk-ok",
        defaultModel: "m",
      },
    )
    expect(privateBlocked.status).toBe(400)
    expect(((await privateBlocked.json()) as { code: string }).code).toBe(
      "MODEL_BASE_URL_FORBIDDEN",
    )

    // Three protocols: /models list headers and /models 404 -> protocol probe fallback paths & headers.
    const specs = [
      {
        provider: "openai",
        apiProtocol: "openai-responses",
        path: "/v1/responses",
        key: "sk-resp-777",
      },
      {
        provider: "openai-compatible",
        apiProtocol: "openai-chat",
        path: "/v1/chat/completions",
        key: "sk-chat-888",
      },
      {
        provider: "anthropic",
        apiProtocol: "anthropic-messages",
        path: "/v1/messages",
        key: "sk-ant-999",
      },
    ] as const
    for (const s of specs) {
      modelsStatus = "ok"
      probeStatus = null
      stubCalls.length = 0
      const r1 = await call(
        app,
        "POST",
        `${connectionsPath}/test`,
        user.cookie,
        {
          provider: s.provider,
          apiProtocol: s.apiProtocol,
          baseUrl: `${stubOrigin}/v1`,
          apiKey: s.key,
          defaultModel: "m",
        },
      )
      expect(r1.status).toBe(200)
      expect(((await r1.json()) as { method: string }).method).toBe("models")
      const listCall = must(stubCalls.find((c) => c.method === "GET"))
      expect(listCall.path).toBe("/v1/models")
      if (s.apiProtocol === "anthropic-messages") {
        expect(listCall.apiKeyHeader).toBe(s.key)
        expect(listCall.anthropicVersion).toBe("2023-06-01")
      } else {
        expect(listCall.authorization).toBe(`Bearer ${s.key}`)
      }

      modelsStatus = 404
      stubCalls.length = 0
      const r2 = await call(
        app,
        "POST",
        `${connectionsPath}/test`,
        user.cookie,
        {
          provider: s.provider,
          apiProtocol: s.apiProtocol,
          baseUrl: `${stubOrigin}/v1`,
          apiKey: s.key,
          defaultModel: "m",
        },
      )
      expect(r2.status).toBe(200)
      expect(((await r2.json()) as { method: string }).method).toBe("probe")
      const probeCall = must(stubCalls.find((c) => c.method === "POST"))
      expect(probeCall.path).toBe(s.path)
      if (s.apiProtocol === "anthropic-messages") {
        expect(probeCall.apiKeyHeader).toBe(s.key)
        expect(probeCall.anthropicVersion).toBe("2023-06-01")
      } else {
        expect(probeCall.authorization).toBe(`Bearer ${s.key}`)
      }
    }
    modelsStatus = "ok"
    probeStatus = null

    // Error-code matrix -> API codes -> specific Chinese dictionary mapping via modelConnectionErrorMessage.
    const errorCases: {
      ms: "ok" | number
      ps: number | null
      url?: string
      expectStatus: number
      code: string
    }[] = [
      { ms: 401, ps: null, expectStatus: 400, code: "MODEL_KEY_INVALID" },
      { ms: 403, ps: null, expectStatus: 400, code: "MODEL_KEY_INVALID" },
      { ms: 429, ps: null, expectStatus: 503, code: "MODEL_QUOTA_EXCEEDED" },
      { ms: 404, ps: 404, expectStatus: 400, code: "MODEL_NOT_FOUND" },
      {
        ms: 500,
        ps: 500,
        expectStatus: 503,
        code: "MODEL_TEST_FAILED",
      },
      {
        ms: 503,
        ps: 502,
        expectStatus: 503,
        code: "MODEL_TEST_FAILED",
      },
    ]
    try {
      for (const ec of errorCases) {
        modelsStatus = ec.ms
        probeStatus = ec.ps
        const res = await call(
          app,
          "POST",
          `${connectionsPath}/test`,
          user.cookie,
          {
            provider: "openai-compatible",
            apiProtocol: "openai-chat",
            baseUrl: `${stubOrigin}/v1`,
            apiKey: "sk-any-valid",
            defaultModel: "m",
          },
        )
        expect(res.status).toBe(ec.expectStatus)
        const code = ((await res.json()) as { code: string }).code
        expect(code).toBe(ec.code)
        const zh = modelConnectionErrorMessage(code)
        expect(zh).toBe(
          (zhCNData.models.errors as Record<string, string>)[code] ?? "",
        )
        expect(zh).not.toBe(zhCNData.models.errorGeneric)
      }

      // Closed loopback port (network unreachable) -> MODEL_ENDPOINT_UNREACHABLE.
      const tmp = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch: () => new Response("x"),
      })
      const closedPort = tmp.port
      tmp.stop(true)
      modelsStatus = "ok"
      probeStatus = null
      const netRes = await call(
        app,
        "POST",
        `${connectionsPath}/test`,
        user.cookie,
        {
          provider: "openai-compatible",
          apiProtocol: "openai-chat",
          baseUrl: `http://127.0.0.1:${closedPort}/v1`,
          apiKey: "sk-any-valid",
          defaultModel: "m",
        },
      )
      expect(netRes.status).toBe(503)
      expect(((await netRes.json()) as { code: string }).code).toBe(
        "MODEL_ENDPOINT_UNREACHABLE",
      )
      expect(modelConnectionErrorMessage("MODEL_ENDPOINT_UNREACHABLE")).toBe(
        zhCNData.models.errors.MODEL_ENDPOINT_UNREACHABLE,
      )
    } finally {
      modelsStatus = "ok"
      probeStatus = null
    }
  }, 45_000)

  test("deleting connection before queued run executes fails with MODEL_CONNECTION_UNAVAILABLE and never falls back to platform key", async () => {
    await worker.ready()
    const user = await account("DeletedConnUser")
    const connRes = await call(app, "POST", connectionsPath, user.cookie, {
      provider: "openai-compatible",
      apiProtocol: "openai-chat",
      label: "即将删除的连接",
      baseUrl: `${stubOrigin}/v1`,
      apiKey: "sk-deleted-conn-secret-1234",
      defaultModel: "m-shared",
    })
    expect(connRes.status).toBe(201)
    const conn = (await connRes.json()) as { id: string }

    const botRes = await call(app, "POST", "/api/v1/agents", user.cookie, {
      name: "删除连接测试助手",
      instructions: "直接回答。",
      avatar: "orbit",
      textStats: false,
      model: {
        provider: "openai-compatible",
        model: "m-shared",
        modelConnectionId: conn.id,
        apiProtocol: "openai-chat",
      },
    })
    expect(botRes.status).toBe(201)
    const bot = (await botRes.json()) as { id: string; actorId: string }

    // Remove connection row so any fallback to platform catalog trap would be observable.
    await sql`delete from flockai.model_connections where id = ${conn.id}`
    trapCalls = 0

    const chat = await im.startDirect(user.actorId, bot.actorId)
    if (!chat) throw new Error("direct chat missing")
    const sent = await im.send(chat.id, user.actorId, {
      clientMessageId: crypto.randomUUID(),
      text: "连接已删除后的触发",
    })
    if (sent.status !== "ok") throw new Error("send failed")
    const run = await store.submit({
      agentId: bot.id,
      actorId: user.actorId,
      conversationId: chat.id,
      triggerMessageId: sent.message.id,
    })
    if (!run) throw new Error("run submit failed")

    const failed = await untilView(run.id, user.actorId)
    expect(failed.state).toBe("failed")
    expect(failed.error).toBe("MODEL_CONNECTION_UNAVAILABLE")
    expect(trapCalls).toBe(0)
    expect(zhCNData.runs.modelConnectionUnavailable).toContain("模型连接已失效")
    expect(zhCNData.runs.modelConnectionUnavailable).not.toMatch(/[A-Za-z]/)
  }, 30_000)

  test("catalog version/sample parity, different templates independent, same template idempotent and zero hidden runs", async () => {
    const user = await account("TemplateCrossUser")
    const listRes = await call(
      app,
      "GET",
      "/api/v1/agent-templates",
      user.cookie,
    )
    expect(listRes.status).toBe(200)
    const catalog = botTemplateListSchema.parse(await listRes.json())
    for (const item of catalog.items) {
      const src = findBotTemplate(item.id)
      expect(src).toBeDefined()
      expect(item.version).toBe(src?.version ?? -1)
      expect(item.sample).toBe(src?.sample ?? "missing")
    }

    const usePath = "/api/v1/agent-templates/from-template"
    const makeBody = (id: string, version: number) => ({
      templateId: id,
      version,
      model: { provider: "openai", model: "gpt-ms607-tpl" },
    })
    const tA = must(botTemplates.find((t) => t.id === "general-assistant"))
    const tB = must(botTemplates.find((t) => t.id === "writing-polisher"))

    const rA1 = await call(
      app,
      "POST",
      usePath,
      user.cookie,
      makeBody(tA.id, tA.version),
    )
    expect(rA1.status).toBe(201)
    const a1 = (await rA1.json()) as {
      agent: { id: string }
      conversationId: string
      created: boolean
    }
    expect(a1.created).toBe(true)

    const rB1 = await call(
      app,
      "POST",
      usePath,
      user.cookie,
      makeBody(tB.id, tB.version),
    )
    expect(rB1.status).toBe(201)
    const b1 = (await rB1.json()) as {
      agent: { id: string }
      conversationId: string
      created: boolean
    }
    expect(b1.created).toBe(true)
    expect(b1.agent.id).not.toBe(a1.agent.id)
    expect(b1.conversationId).not.toBe(a1.conversationId)

    const rA2 = await call(
      app,
      "POST",
      usePath,
      user.cookie,
      makeBody(tA.id, tA.version),
    )
    const a2 = (await rA2.json()) as {
      agent: { id: string }
      conversationId: string
      created: boolean
    }
    expect(a2.created).toBe(false)
    expect(a2.agent.id).toBe(a1.agent.id)
    expect(a2.conversationId).toBe(a1.conversationId)

    // Preset welcome messages only; zero agent_runs created by template creation.
    const runCount = await sql`
      select count(*)::int as n from flockai.agent_runs r
      join flockai.agents a on a.id = r.agent_id
      where a.owner_id = ${user.userId}
    `
    expect(runCount[0].n).toBe(0)

    const msgA = await sql`
      select text from flockai.messages where conversation_id = ${a1.conversationId}
    `
    const msgB = await sql`
      select text from flockai.messages where conversation_id = ${b1.conversationId}
    `
    expect(msgA.map((r: { text: string }) => r.text)).toEqual([
      tA.welcomeMessage,
    ])
    expect(msgB.map((r: { text: string }) => r.text)).toEqual([
      tB.welcomeMessage,
    ])
  })
})
