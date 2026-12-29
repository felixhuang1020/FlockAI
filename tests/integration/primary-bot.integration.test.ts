import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { createAgentRunStore, openDatabase } from "@flockai/database"
import { createIm } from "@flockai/im"
import {
  agentLimitsSchema,
  agentRecordSchema,
  agentSettingsSchema,
  meSchema,
  primaryBotPreset,
  primaryEnsureResultSchema,
} from "@flockai/protocol"
import { MockLanguageModelV4 } from "ai/test"
import { SQL } from "bun"
import { createApp } from "../../apps/server/src/app"
import { readImConfig } from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { PRIMARY_STEWARD_PROMPT } from "../../packages/agent/src/index"
import { readAgentConfiguration } from "../../packages/database/src/agent-configuration"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const url = testDatabaseUrl()
const redisUrl = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56381"
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const im = createIm(db)
const store = createAgentRunStore(db)
const auth = createAuth(
  db,
  origin,
  "ms7-01-primary-integration-secret-0123456789abcd",
  { windowSeconds: 60, signUp: 5000, signIn: 5000 },
)
const limits = readImConfig({
  IM_WRITES_PER_MINUTE: "5000",
  IM_RECALL_WINDOW_HOURS: "72",
})
const realtime = createRealtime({ auth, db, im, appOrigin: origin, limits })

const originalCatalog = process.env.AGENT_MODELS
process.env.AGENT_MODELS = '[{"provider":"mock","model":"local"}]'
const app = createApp(
  origin,
  async () => {},
  { auth, db },
  {
    im,
    realtime,
    limits,
    modelConnections: {
      masterSecret: "ms7-01-master-secret-0123456789abcdef",
      allowPrivateBaseUrl: true,
    },
  },
)

afterAll(async () => {
  if (originalCatalog === undefined) delete process.env.AGENT_MODELS
  else process.env.AGENT_MODELS = originalCatalog
  realtime.stop()
  await Promise.all([close(), sql.close()])
})

function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error("Expected value")
  return v
}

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

async function account(name: string) {
  const response = await auth.api.signUpEmail({
    body: {
      name,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Primary bot password 123!",
    },
    asResponse: true,
  })
  expect(response.status).toBe(200)
  const cookie =
    must(
      response.headers.getSetCookie().find((v) => v.includes("session_token=")),
    ).split(";")[0] ?? ""
  const me = meSchema.parse(
    await (await call("GET", "/api/v1/me", cookie)).json(),
  )
  return { cookie, actorId: me.actor.id, userId: me.user.id }
}

function replyPart(text: string) {
  return [
    { type: "text-start", id: "out" } as const,
    { type: "text-delta", id: "out", delta: text } as const,
    { type: "text-end", id: "out" } as const,
    {
      type: "finish",
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 4, text: 4, reasoning: 0 },
      },
    } as const,
  ]
}

function modelOf(text: string) {
  return new MockLanguageModelV4({
    doStream: [
      {
        stream: new ReadableStream({
          start(stream) {
            for (const part of replyPart(text)) stream.enqueue(part)
            stream.close()
          },
        }),
      },
    ] as never,
  })
}

async function runOneBotWithMock(opts: {
  agentId: string
  actorId: string
  conversationId: string
  cookie: string
  mock: MockLanguageModelV4
}) {
  const sentRes = await call(
    "POST",
    `/api/v1/conversations/${opts.conversationId}/messages`,
    opts.cookie,
    {
      clientMessageId: crypto.randomUUID(),
      text: `触发 ${crypto.randomUUID().slice(0, 6)}`,
    },
  )
  expect(sentRes.status).toBe(200)
  const triggerId = ((await sentRes.json()) as { id: string }).id
  const worker = createAgentWorker({
    store,
    redisUrl,
    limits: agentLimitsSchema.parse({ timeoutMs: 15_000 }),
    resolveModel: (_sel, ctx) => {
      if (ctx?.agentId !== opts.agentId)
        throw new Error("Ignore foreign run outside this test")
      return opts.mock
    },
    prefix: `flockai-ms701-test-${crypto.randomUUID()}`,
  })
  try {
    await worker.ready()
    const deadline = Date.now() + 15_000
    let settled: Awaited<ReturnType<typeof store.view>>
    for (;;) {
      const rows = await sql`
        select id from flockai.agent_runs
        where trigger_message_id = ${triggerId} and agent_id = ${opts.agentId}
        order by attempt desc limit 1
      `
      if (rows[0]?.id) {
        settled = await store.view(rows[0].id as string, opts.actorId)
        if (
          settled &&
          ["completed", "failed", "cancelled"].includes(settled.state)
        )
          return must(settled)
      }
      if (Date.now() > deadline) throw new Error("Run timed out")
      await Bun.sleep(40)
    }
  } finally {
    await worker.close()
  }
}

describe("MS7-01 primary bot identity and idempotent ensure", () => {
  test("concurrent ensure creates one lifetime row, pins once, never resurrects when disabled and supports manual enable & rename", async () => {
    const user = await account("PrimaryOwner")
    const other = await account("OtherUser")

    const results = await Promise.all(
      Array.from({ length: 12 }, async () => {
        const res = await call(
          "POST",
          "/api/v1/agents/primary/ensure",
          user.cookie,
        )
        expect([200, 201]).toContain(res.status)
        return primaryEnsureResultSchema.parse(await res.json())
      }),
    )
    const createdCount = results.filter((r) => r.created).length
    expect(createdCount).toBe(1)
    const first = must(results[0])
    for (const r of results) {
      expect(r.agent.id).toBe(first.agent.id)
      expect(r.conversationId).toBe(first.conversationId)
      expect(r.agent.isPrimary).toBe(true)
      expect(r.agent.name).toBe(primaryBotPreset.name)
    }

    const dbCounts = await sql`
      select
        (select count(*)::int from flockai.agents where owner_id = ${user.userId} and is_primary) as primary_count,
        (select count(*)::int from flockai.agents where owner_id = ${user.userId}) as total_bots
    `
    expect(dbCounts[0].primary_count).toBe(1)
    expect(dbCounts[0].total_bots).toBe(1)

    // Welcome message exists with zero hidden runs.
    const runRows = await sql`
      select count(*)::int as c from flockai.agent_runs r
      join flockai.agents a on a.id = r.agent_id where a.owner_id = ${user.userId}
    `
    expect(runRows[0].c).toBe(0)
    const msgRows = await sql`
      select text, sender_actor_id from flockai.messages where conversation_id = ${first.conversationId}
    `
    expect(msgRows.length).toBe(1)
    expect(msgRows[0].text).toBe(primaryBotPreset.welcomeMessage)
    expect(msgRows[0].sender_actor_id).toBe(first.agent.actorId)

    // First creation pinned owner's membership and peer.agent.isPrimary projects in detail.
    const list1 = (await (
      await call("GET", "/api/v1/conversations?scope=all", user.cookie)
    ).json()) as {
      items: {
        id: string
        pinned?: boolean
        type: string
        peer?: { agent?: { isPrimary?: boolean } }
      }[]
    }
    const item1 = must(list1.items.find((i) => i.id === first.conversationId))
    expect(item1.pinned).toBe(true)
    expect(item1.peer?.agent?.isPrimary).toBe(true)
    const detail1 = (await (
      await call(
        "GET",
        `/api/v1/conversations/${first.conversationId}`,
        user.cookie,
      )
    ).json()) as {
      conversation: { peer?: { agent?: { isPrimary?: boolean } } }
    }
    expect(detail1.conversation.peer?.agent?.isPrimary).toBe(true)

    // User unpins -> subsequent ensure must NOT re-pin.
    const unpin = await call(
      "PATCH",
      `/api/v1/conversations/${first.conversationId}/preferences`,
      user.cookie,
      { pinned: false },
    )
    expect(unpin.status).toBe(200)
    const againEnsure = await call(
      "POST",
      "/api/v1/agents/primary/ensure",
      user.cookie,
    )
    expect((await againEnsure.json()) as { created: boolean }).toMatchObject({
      created: false,
    })
    const list2 = (await (
      await call("GET", "/api/v1/conversations?scope=all", user.cookie)
    ).json()) as {
      items: { id: string; pinned?: boolean }[]
    }
    expect(
      must(list2.items.find((i) => i.id === first.conversationId)).pinned,
    ).toBe(false)

    // Deactivate (archive) primary -> ensure never auto-resurrects or creates a second row.
    const del = await call(
      "DELETE",
      `/api/v1/agents/${first.agent.id}`,
      user.cookie,
    )
    expect(del.status).toBe(200)
    const disabledEnsure = await call(
      "POST",
      "/api/v1/agents/primary/ensure",
      user.cookie,
    )
    const disabledParsed = primaryEnsureResultSchema.parse(
      await disabledEnsure.json(),
    )
    expect(disabledParsed.created).toBe(false)
    expect(disabledParsed.agent.enabled).toBe(false)
    expect(disabledParsed.agent.id).toBe(first.agent.id)

    // Partial unique index in DB blocks a second primary row even with enabled=false.
    let uniqueErr: { code?: string; message?: string } | undefined
    try {
      await sql`insert into flockai.agents (owner_id, configuration, is_primary, enabled)
        values (${user.userId}, ${{ name: "伪主", instructions: "x", model: { provider: "mock", model: "local" } }}::jsonb, true, false)`
    } catch (e) {
      uniqueErr = e as { code?: string; message?: string }
    }
    expect(
      uniqueErr?.code === "23505" ||
        String(uniqueErr?.message).includes("agents_primary_owner_idx"),
    ).toBe(true)

    // Only owner can re-enable; manual enable works.
    expect(
      (
        await call(
          "POST",
          `/api/v1/agents/${first.agent.id}/enable`,
          other.cookie,
        )
      ).status,
    ).toBe(404)
    const enableRes = await call(
      "POST",
      `/api/v1/agents/${first.agent.id}/enable`,
      user.cookie,
    )
    expect(enableRes.status).toBe(200)
    expect(agentRecordSchema.parse(await enableRes.json()).enabled).toBe(true)

    // Rename & avatar via normal Bot settings flow preserves is_primary column.
    const settingsBody = {
      name: "小福改名版",
      instructions: primaryBotPreset.instructions,
      model: { provider: "mock", model: "local" },
      avatar: "prism",
      color: "fjord",
      description: "用户改过的职责",
      textStats: false,
    }
    expect(agentSettingsSchema.safeParse(settingsBody).success).toBe(true)
    const patchRes = await call(
      "PATCH",
      `/api/v1/agents/${first.agent.id}`,
      user.cookie,
      settingsBody,
    )
    expect(patchRes.status).toBe(200)
    const renamed = agentRecordSchema.parse(await patchRes.json())
    expect(renamed.name).toBe("小福改名版")
    expect(renamed.avatar).toBe("prism")
    expect(renamed.isPrimary).toBe(true)

    // Ordinary bot defaults isPrimary=false; created_by_agent_id FK has ON DELETE SET NULL and never grants is_primary.
    const ordinaryRes = await call("POST", "/api/v1/agents", user.cookie, {
      ...settingsBody,
      name: "普通助手",
      avatar: "orbit",
    })
    expect(ordinaryRes.status).toBe(201)
    const ordinary = agentRecordSchema.parse(await ordinaryRes.json())
    expect(ordinary.isPrimary).toBe(false)
    await sql`update flockai.agents set created_by_agent_id = ${first.agent.id} where id = ${ordinary.id}`
    const traced = agentRecordSchema.parse(
      await (
        await call("GET", `/api/v1/agents/${ordinary.id}`, user.cookie)
      ).json(),
    )
    expect(traced.createdByAgentId).toBe(first.agent.id)
    expect(traced.isPrimary).toBe(false)
    const fkRows = await sql`
      select confdeltype from pg_constraint where conname = 'agents_created_by_agent_id_agents_id_fk'
    `
    expect(fkRows[0]?.confdeltype).toBe("n")
  })

  test("Worker prepends fixed steward prompt to custom instructions only for primary bot runs and snapshots isPrimary", async () => {
    const user = await account("PromptOwner")
    const ensureRes = await call(
      "POST",
      "/api/v1/agents/primary/ensure",
      user.cookie,
    )
    const ensured = primaryEnsureResultSchema.parse(await ensureRes.json())
    const customInstruction = "用户自定义段落：请用简短列表回答我的问题。"

    // Update editable custom instructions; steward prefix must stay server-fixed at execution.
    const upd = await call(
      "PATCH",
      `/api/v1/agents/${ensured.agent.id}`,
      user.cookie,
      {
        name: ensured.agent.name,
        instructions: customInstruction,
        model: { provider: "mock", model: "local" },
        avatar: ensured.agent.avatar,
        color: "teal",
        description: primaryBotPreset.description,
        textStats: false,
      },
    )
    expect(upd.status).toBe(200)

    const memoryPath = `/api/v1/agents/${ensured.agent.id}/memory`
    expect(
      (
        await call("POST", `${memoryPath}/notes`, user.cookie, {
          text: "用户确认的私人便签",
        })
      ).status,
    ).toBe(201)
    expect(
      (await call("PATCH", memoryPath, user.cookie, { enabled: true })).status,
    ).toBe(200)
    const mockP = modelOf("主智能体回复")
    const settledP = await runOneBotWithMock({
      agentId: ensured.agent.id,
      actorId: user.actorId,
      conversationId: ensured.conversationId,
      cookie: user.cookie,
      mock: mockP,
    })
    expect(settledP.state).toBe("completed")
    expect(mockP.doStreamCalls.length).toBe(1)
    const pPrompt = mockP.doStreamCalls[0]?.prompt ?? []
    const pSys = must(pPrompt.find((m) => m.role === "system")?.content)
    expect(typeof pSys).toBe("string")
    expect(String(pSys).startsWith(PRIMARY_STEWARD_PROMPT)).toBe(true)
    expect(String(pSys).includes(customInstruction)).toBe(true)
    expect(String(pSys)).toContain("用户确认的私人便签")
    const pCfgRows = await sql`
      select configuration from flockai.agent_runs where id = ${settledP.id}
    `
    expect(readAgentConfiguration(pCfgRows[0]?.configuration).isPrimary).toBe(
      true,
    )

    const ordinaryBot = (await (
      await call("POST", "/api/v1/agents", user.cookie, {
        name: "普通机器人",
        instructions: "普通机器人独立人设",
        model: { provider: "mock", model: "local" },
        avatar: "orbit",
        textStats: false,
      })
    ).json()) as { id: string; actorId: string }
    const ordChat = await im.startDirect(user.actorId, ordinaryBot.actorId)
    const ordChatId = must(ordChat?.id)
    const mockO = modelOf("普通回复")
    const settledO = await runOneBotWithMock({
      agentId: ordinaryBot.id,
      actorId: user.actorId,
      conversationId: ordChatId,
      cookie: user.cookie,
      mock: mockO,
    })
    expect(settledO.state).toBe("completed")
    const oPrompt = mockO.doStreamCalls[0]?.prompt ?? []
    const oSys = String(must(oPrompt.find((m) => m.role === "system")?.content))
    expect(oSys.startsWith("普通机器人独立人设")).toBe(true)
    expect(oSys).not.toContain(PRIMARY_STEWARD_PROMPT)
    expect(oSys).not.toContain("用户确认的私人便签")
  }, 40_000)
})
