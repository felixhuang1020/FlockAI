import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { createAgentRunStore, openDatabase } from "@flockai/database"
import { readAgentConfiguration } from "../../packages/database/src/agent-configuration"
import { createIm } from "@flockai/im"
import {
  agentLimitsSchema,
  agentRecordSchema,
  meSchema,
} from "@flockai/protocol"
import { textStatsName } from "@flockai/tools"
import { SQL } from "bun"
import { MockLanguageModelV4 } from "ai/test"
import { createApp } from "../../apps/server/src/app"
import { readImConfig } from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { testDatabaseUrl } from "../test-database"

const url = testDatabaseUrl()
const redisUrl = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56381"
const origin = "http://127.0.0.1:3300"
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const store = createAgentRunStore(db)
const im = createIm(db)
const auth = createAuth(
  db,
  origin,
  "ms6-03-run-mode-secret-not-for-production-123",
)
const limits = agentLimitsSchema.parse({ timeoutMs: 10_000 })
const imLimits = readImConfig({
  IM_WRITES_PER_MINUTE: "5000",
  IM_RECALL_WINDOW_HOURS: "72",
})
const realtime = createRealtime({
  auth,
  db,
  im,
  appOrigin: origin,
  limits: imLimits,
})
const originalCatalog = process.env.AGENT_MODELS
process.env.AGENT_MODELS = '[{"provider":"openai","model":"gpt-mode-test"}]'
const app = createApp(
  origin,
  async () => {},
  { auth, db },
  { im, realtime, limits: imLimits },
)

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 4, text: 4, reasoning: 0 },
}

function replyPart(text: string) {
  return [
    { type: "text-start", id: "out" } as const,
    { type: "text-delta", id: "out", delta: text } as const,
    { type: "text-end", id: "out" } as const,
    {
      type: "finish",
      finishReason: { unified: "stop", raw: undefined },
      usage,
    } as const,
  ]
}

function toolCallPart(callId: string) {
  return [
    {
      type: "tool-call",
      toolCallId: callId,
      toolName: textStatsName,
      input: JSON.stringify({ text: "工具测试输入" }),
    } as const,
    {
      type: "finish",
      finishReason: { unified: "tool-calls", raw: undefined },
      usage,
    } as const,
  ]
}

function modelOf(...steps: (readonly unknown[])[]) {
  return new MockLanguageModelV4({
    doStream: steps.map((parts) => ({
      stream: new ReadableStream({
        start(stream) {
          for (const part of parts) stream.enqueue(part)
          stream.close()
        },
      }),
    })) as never,
  })
}

afterAll(async () => {
  if (originalCatalog === undefined) delete process.env.AGENT_MODELS
  else process.env.AGENT_MODELS = originalCatalog
  realtime.stop()
  await Promise.all([close(), sql.close()])
})

function parseJson(value: unknown): unknown {
  return typeof value === "string" ? JSON.parse(value) : value
}

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error("Expected value")
  return value
}

async function account(name: string) {
  const response = await auth.api.signUpEmail({
    body: {
      name,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Run mode password 123!",
    },
    asResponse: true,
  })
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.includes("session_token="))
    ?.split(";")[0]
  if (!cookie) throw new Error("No cookie")
  const me = meSchema.parse(
    await (
      await app.request(
        new Request(new URL("/api/v1/me", origin), {
          headers: { Cookie: cookie },
        }),
      )
    ).json(),
  )
  return { cookie, userId: me.user.id, actorId: me.actor.id }
}

async function botFixture(tools: string[] = [textStatsName]) {
  const owner = await account("ModeOwner")
  const botRes = await app.request(
    new Request(new URL("/api/v1/agents", origin), {
      method: "POST",
      headers: {
        Cookie: owner.cookie,
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "档位测试助手",
        instructions: "测试档位预算。",
        model: { provider: "openai", model: "gpt-mode-test" },
        avatar: "orbit",
        color: "clay",
        textStats: tools.length > 0,
      }),
    }),
  )
  expect(botRes.status).toBe(201)
  const bot = agentRecordSchema.parse(await botRes.json())
  const chat = await im.startDirect(owner.actorId, bot.actorId)
  if (!chat) throw new Error("Direct chat missing")
  return {
    owner,
    agentId: bot.id,
    botActorId: bot.actorId,
    chatId: chat.id,
  }
}

async function sendViaHttp(
  cookie: string,
  chatId: string,
  body: Record<string, unknown>,
) {
  return app.request(
    new Request(new URL(`/api/v1/conversations/${chatId}/messages`, origin), {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        clientMessageId: crypto.randomUUID(),
        text: "测试消息",
        ...body,
      }),
    }),
  )
}

function startWorker(
  mock: MockLanguageModelV4,
  agentId: string,
  workerLimits = limits,
) {
  return createAgentWorker({
    store,
    redisUrl,
    limits: workerLimits,
    resolveModel: (_selection, context) => {
      if (context?.agentId !== agentId)
        throw new Error("Ignore foreign outbox job from another test case")
      return mock
    },
    prefix: `flockai-ms603-test-${crypto.randomUUID()}`,
  })
}

async function waitRun(runId: string, actorId: string) {
  const deadline = Date.now() + 10_000
  for (;;) {
    const view = await store.view(runId, actorId)
    if (view && ["completed", "failed", "cancelled"].includes(view.state))
      return view
    if (Date.now() > deadline) throw new Error("Run timeout")
    await Bun.sleep(40)
  }
}

async function findRunIdForTrigger(triggerMessageId: string) {
  const rows = await sql`
    select id from flockai.agent_runs where trigger_message_id = ${triggerMessageId} order by attempt desc limit 1
  `
  return must(rows[0]?.id as string | undefined)
}

async function toolExecutionsCount(runId: string) {
  const rows = await sql`
    select count(*)::int as c from flockai.tool_executions where run_id = ${runId}
  `
  return Number(rows[0]?.c ?? 0)
}

describe("MS6-03 quick/smart run modes enforce budget and tools server-side", () => {
  test("quick mode snapshots runMode, strips tools even when bot is authorized, and completes in one model call", async () => {
    const f = await botFixture([textStatsName])
    const res = await sendViaHttp(f.owner.cookie, f.chatId, {
      text: "快速回答请直接说结论",
      runMode: "quick",
    })
    expect(res.status).toBe(200)
    const sent = (await res.json()) as { id: string }
    const runId = await findRunIdForTrigger(sent.id)

    const rows = await sql`
      select configuration, allowed_tools as "allowedTools" from flockai.agent_runs where id = ${runId}
    `
    expect(readAgentConfiguration(rows[0]?.configuration).runMode).toBe("quick")
    expect(parseJson(rows[0]?.allowedTools)).toEqual([])

    const mock = modelOf(replyPart("快速回答完成"))
    const job = startWorker(mock, f.agentId)
    try {
      await job.ready()
      const settled = await waitRun(runId, f.owner.actorId)
      if (settled.state !== "completed")
        throw new Error(
          `quick run failed: error=${settled.error} calls=${mock.doStreamCalls.length} output=${settled.output}`,
        )
      expect(settled.state).toBe("completed")
      expect(settled.output).toBe("快速回答完成")
      expect(mock.doStreamCalls.length).toBe(1)
      const toolsGiven = mock.doStreamCalls[0]?.tools
      expect(toolsGiven == null || toolsGiven.length === 0).toBe(true)
      expect(await toolExecutionsCount(runId)).toBe(0)
    } finally {
      await job.close()
    }
  }, 20_000)

  test("quick mode blocks tool execution even if model insists on emitting tool-calls; smart mode executes granted tool", async () => {
    const f = await botFixture([textStatsName])
    // Quick with model insisting on a tool call -> zero tool executions persisted.
    const quickRes = await sendViaHttp(f.owner.cookie, f.chatId, {
      runMode: "quick",
    })
    const quickMsg = (await quickRes.json()) as { id: string }
    const quickRunId = await findRunIdForTrigger(quickMsg.id)
    const stubbornQuickModel = modelOf(
      toolCallPart("call-quick-1"),
      replyPart("不应执行到这里"),
    )
    const quickJob = startWorker(stubbornQuickModel, f.agentId)
    try {
      await quickJob.ready()
      await waitRun(quickRunId, f.owner.actorId)
      expect(await toolExecutionsCount(quickRunId)).toBe(0)
      const qTools = stubbornQuickModel.doStreamCalls[0]?.tools
      expect(qTools == null || qTools.length === 0).toBe(true)
    } finally {
      await quickJob.close()
    }

    // Smart mode on same tool-enabled bot does execute the granted tool and records mode in snapshot.
    const smartRes = await sendViaHttp(f.owner.cookie, f.chatId, {
      runMode: "smart",
    })
    expect(smartRes.status).toBe(200)
    const smartMsg = (await smartRes.json()) as { id: string }
    const smartRunId = await findRunIdForTrigger(smartMsg.id)
    const smartModel = modelOf(
      toolCallPart("call-smart-1"),
      replyPart("智能协作工具结果"),
    )
    const smartJob = startWorker(smartModel, f.agentId)
    try {
      await smartJob.ready()
      const settled = await waitRun(smartRunId, f.owner.actorId)
      expect(settled.state).toBe("completed")
      expect(settled.output).toBe("智能协作工具结果")
      expect(await toolExecutionsCount(smartRunId)).toBe(1)
      expect(smartModel.doStreamCalls.length).toBe(2)
      expect(smartModel.doStreamCalls[0]?.tools?.length).toBeGreaterThan(0)
      const rows = await sql`
        select configuration from flockai.agent_runs where id = ${smartRunId}
      `
      expect(readAgentConfiguration(rows[0]?.configuration).runMode).toBe(
        "smart",
      )
    } finally {
      await smartJob.close()
    }
  }, 30_000)

  test("request cannot inject budget numbers or invalid runMode (400); AGENT_LIMITS hard cap holds for smart and retry inherits mode", async () => {
    const f = await botFixture([textStatsName])
    // Forged numeric budgets and invalid enums rejected by strict schema.
    for (const bad of [
      { runMode: "quick", steps: 99 },
      { runMode: "quick", toolCalls: 99 },
      { runMode: "turbo" },
      { runMode: 123 },
    ]) {
      const res = await sendViaHttp(f.owner.cookie, f.chatId, bad)
      expect(res.status).toBe(400)
    }

    // Hard AGENT_LIMITS cap: worker configured with steps=1 -> smart cannot exceed one model step.
    const smartSend = await sendViaHttp(f.owner.cookie, f.chatId, {
      runMode: "smart",
    })
    const smartMsg = (await smartSend.json()) as { id: string }
    const smartRunId = await findRunIdForTrigger(smartMsg.id)
    const cappedModel = modelOf(
      toolCallPart("cap-step-1"),
      replyPart("step2-should-not-run"),
    )
    const cappedLimits = agentLimitsSchema.parse({
      steps: 1,
      toolCalls: 2,
      timeoutMs: 10_000,
    })
    const cappedJob = startWorker(cappedModel, f.agentId, cappedLimits)
    try {
      await cappedJob.ready()
      await waitRun(smartRunId, f.owner.actorId)
      expect(cappedModel.doStreamCalls.length).toBe(1)
    } finally {
      await cappedJob.close()
    }

    // Retry of a failed quick run inherits quick mode (does not regain tools on retry).
    const quickFailSend = await sendViaHttp(f.owner.cookie, f.chatId, {
      runMode: "quick",
    })
    const quickFailMsg = (await quickFailSend.json()) as { id: string }
    const quickFailRunId = await findRunIdForTrigger(quickFailMsg.id)
    // Claim and fail via store.finish directly is internal; use stubborn quick model then close worker to leave failed.
    const failModel = modelOf(toolCallPart("retry-fail-tool"))
    const failJob = startWorker(failModel, f.agentId)
    try {
      await failJob.ready()
      const failed = await waitRun(quickFailRunId, f.owner.actorId)
      expect(failed.state).toBe("failed")
    } finally {
      await failJob.close()
    }
    const retried = await store.retry(quickFailRunId, f.owner.actorId)
    expect(retried).toBeDefined()
    const retriedRows = await sql`
      select configuration, allowed_tools as "allowedTools" from flockai.agent_runs where id = ${must(retried).id}
    `
    expect(readAgentConfiguration(retriedRows[0]?.configuration).runMode).toBe(
      "quick",
    )
    expect(parseJson(retriedRows[0]?.allowedTools)).toEqual([])
  }, 30_000)
})
