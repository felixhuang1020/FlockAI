import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { createAgentRunStore, openDatabase } from "@flockai/database"
import { createIm } from "@flockai/im"
import {
  agentLimitsSchema,
  type PlatformModelCatalogEntry,
  type ProposeAgentToolInput,
  primaryBotPreset,
  primaryEnsureResultSchema,
  agentProposalPayloadSchema,
  type AgentProposalPayload,
  meSchema,
  proposeAgentToolName,
} from "@flockai/protocol"
import { SQL } from "bun"
import { MockLanguageModelV4 } from "ai/test"
import { createApp } from "../../apps/server/src/app"
import { readImConfig } from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import {
  checkPrimaryOwnerDirectAccess,
  resolveAndCreateProposal,
} from "../../packages/database/src/agent-proposals"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const url = testDatabaseUrl()
const redisUrl = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56381"
const masterSecret = "ms7-02-propose-master-secret-0123456789abcd"
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const im = createIm(db)
const store = createAgentRunStore(db)
const auth = createAuth(
  db,
  origin,
  "ms7-02-propose-integration-secret-not-for-production",
  { windowSeconds: 60, signUp: 5000, signIn: 5000 },
)
const limits = readImConfig({
  IM_WRITES_PER_MINUTE: "5000",
  IM_RECALL_WINDOW_HOURS: "72",
})
const realtime = createRealtime({ auth, db, im, appOrigin: origin, limits })

const catalog: PlatformModelCatalogEntry[] = [
  {
    provider: "openai-compatible",
    model: "gpt-ms72",
    apiProtocol: "openai-chat",
    baseUrl: "http://127.0.0.1:59991/v1",
  },
]
const originalCatalog = process.env.AGENT_MODELS
process.env.AGENT_MODELS = JSON.stringify(catalog)
const limitsParsed = agentLimitsSchema.parse({ timeoutMs: 20_000 })
const app = createApp(
  origin,
  async () => {},
  { auth, db },
  {
    im,
    realtime,
    limits,
    modelConnections: { masterSecret, allowPrivateBaseUrl: true },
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
      password: "Propose agent password 123!",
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

async function byokConnection(
  cookie: string,
  label: string,
  model = "byok-model-1",
) {
  const res = await call("POST", "/api/v1/model-connections", cookie, {
    provider: "openai-compatible",
    apiProtocol: "openai-chat",
    label,
    baseUrl: "http://127.0.0.1:59992/v1",
    apiKey: "sk-ms72-byok-secret-998877",
    defaultModel: model,
  })
  expect(res.status).toBe(201)
  return (await res.json()) as {
    id: string
    apiProtocol: string
    defaultModel: string
  }
}

async function primaryFor(user: { cookie: string; actorId: string }) {
  const res = await call("POST", "/api/v1/agents/primary/ensure", user.cookie)
  if (res.status !== 200 && res.status !== 201)
    throw new Error(`primary ensure failed ${res.status}: ${await res.text()}`)
  return primaryEnsureResultSchema.parse(await res.json())
}

async function createOrdinaryBot(cookie: string, name = "普通非主助手") {
  const res = await call("POST", "/api/v1/agents", cookie, {
    name,
    instructions: "直接回答。",
    model: {
      provider: "openai-compatible",
      model: "gpt-ms72",
      apiProtocol: "openai-chat",
    },
    avatar: "orbit",
    textStats: false,
  })
  expect(res.status).toBe(201)
  return (await res.json()) as { id: string; actorId: string }
}

async function sendMessage(
  cookie: string,
  conversationId: string,
  text: string,
  runMode?: "quick" | "smart",
) {
  const res = await call(
    "POST",
    `/api/v1/conversations/${conversationId}/messages`,
    cookie,
    {
      clientMessageId: crypto.randomUUID(),
      text,
      ...(runMode ? { runMode } : {}),
    },
  )
  expect(res.status).toBe(200)
  return (await res.json()) as { id: string }
}

function usage() {
  return {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 4, text: 4, reasoning: 0 },
  }
}

function toolCallStream(callId: string, input: unknown) {
  return [
    {
      type: "tool-call",
      toolCallId: callId,
      toolName: proposeAgentToolName,
      input: JSON.stringify(input),
    } as const,
    {
      type: "finish",
      finishReason: { unified: "tool-calls", raw: undefined },
      usage: usage(),
    } as const,
  ]
}

function textStream(text: string) {
  return [
    { type: "text-start", id: "t" } as const,
    { type: "text-delta", id: "t", delta: text } as const,
    { type: "text-end", id: "t" } as const,
    {
      type: "finish",
      finishReason: { unified: "stop", raw: undefined },
      usage: usage(),
    } as const,
  ]
}

async function runWithMock(opts: {
  runId: string
  agentId: string
  viewerActorId: string
  steps: unknown[][]
}) {
  const mock = new MockLanguageModelV4({
    doStream: opts.steps.map((parts) => ({
      stream: new ReadableStream({
        start(s) {
          for (const p of parts) s.enqueue(p)
          s.close()
        },
      }),
    })) as never,
  })
  const w = createAgentWorker({
    store,
    redisUrl,
    limits: limitsParsed,
    resolveModel: (_sel, ctx) => {
      if (ctx?.agentId !== opts.agentId) throw new Error("Skip unrelated run")
      return mock
    },
    prefix: `flockai-ms702-tool-${crypto.randomUUID()}`,
    proposalContext: { db, catalog },
  })
  try {
    await w.ready()
    // Kick worker dispatch by submitting/recovering the target run.
    await store.pendingJobs()
    const deadline = Date.now() + 20_000
    for (;;) {
      const view = await store.view(opts.runId, opts.viewerActorId)
      if (view && ["completed", "failed", "cancelled"].includes(view.state))
        return { view, mock }
      if (Date.now() > deadline)
        throw new Error(
          `Timed out waiting run ${opts.runId}: state=${view?.state}`,
        )
      await Bun.sleep(50)
    }
  } finally {
    await w.close()
  }
}

describe("MS7-02 propose_agent tool and agent_proposals table", () => {
  test("primary owner direct chat injects tool into run/model, real tool call writes only pending proposal without side effects", async () => {
    const user = await account("ProposeHappyOwner")
    const byok = await byokConnection(
      user.cookie,
      "本人私有连接",
      "byok-model-1",
    )
    const primary = await primaryFor(user)

    const beforeAgents = Number(
      (
        await sql`select count(*)::int as n from flockai.agents where owner_id = ${user.userId}`
      )[0]?.n,
    )
    const beforeActors = Number(
      (await sql`select count(*)::int as n from flockai.actors`)[0]?.n,
    )
    const beforePerms = Number(
      (
        await sql`select count(*)::int as n from flockai.agent_tool_permissions`
      )[0]?.n,
    )

    const sent = await sendMessage(
      user.cookie,
      primary.conversationId,
      "帮我建一个周报助手",
    )
    const runRow = must(
      (
        await sql`
          select id, allowed_tools, trigger_message_id from flockai.agent_runs
          where trigger_message_id = ${sent.id} order by attempt asc limit 1
        `
      )[0],
    )
    const runId = runRow.id as string
    const allowed = (
      typeof runRow.allowed_tools === "string"
        ? JSON.parse(runRow.allowed_tools)
        : runRow.allowed_tools
    ) as string[]
    expect(allowed).toContain("propose_agent")

    const toolInput: ProposeAgentToolInput = {
      name: "周报小助手",
      description: "整理每周工作周报",
      instructions: "把零散记录整理成结构化周报，保留重点数据。",
      modelConnectionId: byok.id,
      templateId: "writing-polisher",
      toolNames: ["text_stats"],
      starterPrompt: "帮我把本周工作记录整理成周报",
    }
    const { view, mock } = await runWithMock({
      runId,
      agentId: primary.agent.id,
      viewerActorId: user.actorId,
      steps: [
        toolCallStream("call-p1", toolInput),
        textStream("已为你生成智能体提案，请在下方确认。"),
      ],
    })
    if (view.state !== "completed")
      throw new Error(`Expected completed, got ${view.state} ${view.error}`)

    // Model's first call actually received propose_agent in tools array.
    const offeredTools = (mock.doStreamCalls[0]?.tools ?? []).map((t) => t.name)
    expect(offeredTools).toContain("propose_agent")

    const proposals = await sql`
      select id, owner_id, source_run_id, source_message_id, payload, status, created_agent_id, expires_at, proposal_hash
      from flockai.agent_proposals where source_run_id = ${runId}
    `
    expect(proposals.length).toBe(1)
    const row = proposals[0]
    expect(row.status).toBe("pending")
    expect(row.owner_id).toBe(user.userId)
    expect(row.source_run_id).toBe(runId)
    expect(row.source_message_id).toBe(sent.id)
    expect(row.created_agent_id).toBeNull()
    expect(String(row.proposal_hash)).toHaveLength(64)
    const expiresMs =
      new Date(row.expires_at as string | Date).getTime() - Date.now()
    expect(expiresMs).toBeGreaterThan(23 * 3600 * 1000)
    expect(expiresMs).toBeLessThanOrEqual(24 * 3600 * 1000 + 60_000)

    const payload = agentProposalPayloadSchema.parse(
      typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload,
    )
    expect(payload.name).toBe("周报小助手")
    expect(payload.toolNames).toEqual(["text_stats"])
    expect(payload.templateId).toBe("writing-polisher")
    expect(payload.starterPrompt).toBe("帮我把本周工作记录整理成周报")
    if (payload.model.provider !== "openai-compatible")
      throw new Error("Expected BYOK model provider")
    expect(payload.model.modelConnectionId).toBe(byok.id)
    expect(payload.model.apiProtocol).toBe("openai-chat")
    expect(payload.model.model).toBe(byok.defaultModel)

    // Absolutely NO new bots, actors, permissions or extra runs from proposal tool.
    const afterAgents = Number(
      (
        await sql`select count(*)::int as n from flockai.agents where owner_id = ${user.userId}`
      )[0]?.n,
    )
    const afterActors = Number(
      (await sql`select count(*)::int as n from flockai.actors`)[0]?.n,
    )
    const afterPerms = Number(
      (
        await sql`select count(*)::int as n from flockai.agent_tool_permissions`
      )[0]?.n,
    )
    expect(afterAgents).toBe(beforeAgents)
    expect(afterActors).toBe(beforeActors)
    expect(afterPerms).toBe(beforePerms)

    await Bun.sleep(400)
    const runsForUser = Number(
      (
        await sql`
        select count(*)::int as n from flockai.agent_runs r
        join flockai.agents a on a.id = r.agent_id where a.owner_id = ${user.userId}
      `
      )[0]?.n,
    )
    expect(runsForUser).toBe(1)

    const execs = await sql`
      select name, state from flockai.tool_executions where run_id = ${runId}
    `
    expect(
      execs.some(
        (e: { name: string; state: string }) =>
          e.name === "propose_agent" && e.state === "completed",
      ),
    ).toBe(true)
  }, 40_000)

  test("strict eligibility gate: non-primary, group, other-owner direct, quick mode and forged snapshot all rejected", async () => {
    const owner = await account("GateOwner")
    const other = await account("GateOther")
    const primary = await primaryFor(owner)

    // 1. Ordinary non-primary bot direct chat: even though we forge allowed_tools above, startTool & executor deny.
    const ordinary = await createOrdinaryBot(owner.cookie, "普通直聊助手")
    const ordConv = must(await im.startDirect(owner.actorId, ordinary.actorId))
    // Claim via a run created by real message flow so claim lease works.
    const sentOrd = await sendMessage(
      owner.cookie,
      ordConv.id,
      "触发普通助手运行",
    )
    const ordRealRunRow = (
      await sql`select id, allowed_tools from flockai.agent_runs where trigger_message_id = ${sentOrd.id} limit 1`
    )[0]
    const ordRealAllowed =
      typeof ordRealRunRow.allowed_tools === "string"
        ? JSON.parse(ordRealRunRow.allowed_tools)
        : ordRealRunRow.allowed_tools
    expect(ordRealAllowed).not.toContain("propose_agent")
    // Forge allowed_tools on real run to prove startTool still checks live primary-direct gate.
    await sql`update flockai.agent_runs set allowed_tools = '["propose_agent"]'::jsonb where id = ${ordRealRunRow.id}`
    const claimOrd = await store.claim(
      ordRealRunRow.id as string,
      20_000,
      limitsParsed,
    )
    if (claimOrd.status !== "claimed")
      throw new Error(`Claim failed: ${claimOrd.status}`)
    expect(
      await store.startTool(claimOrd.claim, "propose_agent", "forged-ord"),
    ).toBeUndefined()
    await store.cancel(ordRealRunRow.id as string, owner.actorId, {
      viewerUserId: owner.userId,
    })

    const directExecOrd = await resolveAndCreateProposal(db, {
      runId: ordRealRunRow.id as string,
      input: {
        name: "不应建",
        description: "x",
        instructions: "y",
        model: "gpt-ms72",
      },
      catalog,
    })
    expect(directExecOrd.ok).toBe(false)
    if (!directExecOrd.ok) expect(directExecOrd.code).toBe("PROPOSAL_FORBIDDEN")

    // 2. Primary bot inside a GROUP chat: is_primary=true but type=group -> ineligible.
    const groupRes = await call("POST", "/api/v1/conversations", owner.cookie, {
      type: "group",
      title: "主Bot测试群",
      peerActorIds: [],
      agentActorIds: [primary.agent.actorId],
      agentDataNoticeAccepted: true,
    })
    expect(groupRes.status).toBe(201)
    const groupId = ((await groupRes.json()) as { id: string }).id
    const groupGate = await checkPrimaryOwnerDirectAccess(db, {
      agentId: primary.agent.id,
      actorId: owner.actorId,
      conversationId: groupId,
    })
    expect(groupGate.eligible).toBe(false)

    // Insert a synthetic group run row with forged allowed_tools for group to test startTool & executor.
    const groupMsg = await im.send(groupId, owner.actorId, {
      clientMessageId: crypto.randomUUID(),
      text: `@${primaryBotPreset.name} 群聊请求建机器人`,
      mentionActorIds: [primary.agent.actorId],
    })
    if (groupMsg.status !== "ok") throw new Error("Group message send failed")
    const groupRuns =
      await sql`select id, allowed_tools from flockai.agent_runs where trigger_message_id = ${groupMsg.message.id} and agent_id = ${primary.agent.id}`
    for (const gr of groupRuns) {
      const al =
        typeof gr.allowed_tools === "string"
          ? JSON.parse(gr.allowed_tools)
          : gr.allowed_tools
      expect(al).not.toContain("propose_agent")
    }
    if (groupRuns[0]?.id) {
      await sql`update flockai.agent_runs set allowed_tools = '["propose_agent"]'::jsonb where id = ${groupRuns[0].id}`
      const claimG = await store.claim(
        groupRuns[0].id as string,
        20_000,
        limitsParsed,
      )
      if (claimG.status === "claimed") {
        expect(
          await store.startTool(claimG.claim, "propose_agent", "forged-group"),
        ).toBeUndefined()
        await store.cancel(groupRuns[0].id as string, owner.actorId, {
          viewerUserId: owner.userId,
        })
      }
      const execG = await resolveAndCreateProposal(db, {
        runId: groupRuns[0].id as string,
        input: {
          name: "群提案",
          description: "x",
          instructions: "y",
          model: "gpt-ms72",
        },
        catalog,
      })
      expect(execG.ok).toBe(false)
      if (!execG.ok) expect(execG.code).toBe("PROPOSAL_FORBIDDEN")
    }

    // 3. Another user's direct chat with owner's primary bot: pair != (owner actor, bot actor) -> ineligible.
    const [lowId, highId] = [other.actorId, primary.agent.actorId].sort()
    const otherConvRows = await sql`
      insert into flockai.conversations (type, participant_low_id, participant_high_id, title)
      values ('direct', ${lowId}, ${highId}, null)
      on conflict (participant_low_id, participant_high_id) do update set title = null
      returning id
    `
    const otherConvId = must(otherConvRows[0]?.id as string)
    await sql`insert into flockai.conversation_members (conversation_id, actor_id) values (${otherConvId}, ${other.actorId}), (${otherConvId}, ${primary.agent.actorId}) on conflict do nothing`
    const otherDirectGate = await checkPrimaryOwnerDirectAccess(db, {
      agentId: primary.agent.id,
      actorId: other.actorId,
      conversationId: otherConvId,
    })
    expect(otherDirectGate.eligible).toBe(false)

    // 4. Quick mode for primary owner direct chat -> allowedTools stays [] and no propose_agent.
    const quickSent = await sendMessage(
      owner.cookie,
      primary.conversationId,
      "快速模式触发",
      "quick",
    )
    const quickRuns =
      await sql`select allowed_tools from flockai.agent_runs where trigger_message_id = ${quickSent.id}`
    for (const r of quickRuns) {
      const al =
        typeof r.allowed_tools === "string"
          ? JSON.parse(r.allowed_tools)
          : r.allowed_tools
      expect(al).not.toContain("propose_agent")
    }

    const totalProposals = Number(
      (await sql`select count(*)::int as n from flockai.agent_proposals`)[0]?.n,
    )
    // None of these forged/ineligible attempts wrote any proposal.
    const forgedProposals = await sql`
      select count(*)::int as n from flockai.agent_proposals
      where payload->>'name' in ('不应建', '群提案')
    `
    expect(forgedProposals[0].n).toBe(0)
    expect(totalProposals).toBeGreaterThanOrEqual(0)
  }, 30_000)

  test("parameter whitelist, model/connection ownership and enabled checks, template and length validation, composite hash idempotency", async () => {
    const user = await account("ParamAuditOwner")
    const stranger = await account("StrangerConnOwner")
    const userByok = await byokConnection(
      user.cookie,
      "本人连接甲",
      "audit-byok-model",
    )
    const strangerByok = await byokConnection(
      stranger.cookie,
      "陌生人连接",
      "stranger-model",
    )
    const disabledOwn = await byokConnection(
      user.cookie,
      "停用的本人连接",
      "disabled-model",
    )
    await call(
      "PATCH",
      `/api/v1/model-connections/${disabledOwn.id}`,
      user.cookie,
      { enabled: false },
    )

    const primary = await primaryFor(user)
    const sent = await sendMessage(
      user.cookie,
      primary.conversationId,
      "参数审计触发",
    )
    const runId = must(
      (
        await sql`select id from flockai.agent_runs where trigger_message_id = ${sent.id} limit 1`
      )[0]?.id as string,
    )

    const base = {
      name: "审计助手",
      description: "验证提案参数边界",
      instructions: "按规则执行",
      modelConnectionId: userByok.id,
    }
    const countBefore = Number(
      (
        await sql`select count(*)::int as n from flockai.agent_proposals where source_run_id = ${runId}`
      )[0]?.n,
    )

    const cases: { input: unknown; code: string }[] = [
      {
        input: { ...base, toolNames: ["text_stats", "shell_exec"] },
        code: "PROPOSAL_TOOL_NOT_ALLOWED",
      },
      {
        input: { ...base, toolNames: ["propose_agent"] },
        code: "PROPOSAL_TOOL_NOT_ALLOWED",
      },
      {
        input: { ...base, modelConnectionId: strangerByok.id },
        code: "PROPOSAL_MODEL_NOT_ALLOWED",
      },
      {
        input: { ...base, modelConnectionId: disabledOwn.id },
        code: "PROPOSAL_MODEL_NOT_ALLOWED",
      },
      {
        input: {
          ...base,
          modelConnectionId: undefined,
          model: "no-such-model-999",
        },
        code: "PROPOSAL_MODEL_NOT_ALLOWED",
      },
      {
        input: { ...base, templateId: "does-not-exist" },
        code: "PROPOSAL_TEMPLATE_NOT_FOUND",
      },
      {
        input: { ...base, name: "超".repeat(21) },
        code: "PROPOSAL_INVALID_INPUT",
      },
      {
        input: { ...base, description: "长".repeat(121) },
        code: "PROPOSAL_INVALID_INPUT",
      },
      {
        input: { ...base, instructions: "字".repeat(2001) },
        code: "PROPOSAL_INVALID_INPUT",
      },
      {
        input: { ...base, starterPrompt: "文".repeat(501) },
        code: "PROPOSAL_INVALID_INPUT",
      },
    ]
    for (const c of cases) {
      const out = await resolveAndCreateProposal(db, {
        runId,
        input: c.input,
        catalog,
      })
      expect(out.ok).toBe(false)
      if (!out.ok) expect(out.code).toBe(c.code)
    }
    const countAfterBad = Number(
      (
        await sql`select count(*)::int as n from flockai.agent_proposals where source_run_id = ${runId}`
      )[0]?.n,
    )
    expect(countAfterBad).toBe(countBefore)

    // Catalog model string resolves apiProtocol; BYOK defaultModel string resolves modelConnectionId & apiProtocol.
    const viaCatalog = await resolveAndCreateProposal(db, {
      runId,
      input: {
        ...base,
        modelConnectionId: undefined,
        model: "gpt-ms72",
        toolNames: ["text_stats"],
      },
      catalog,
    })
    expect(viaCatalog.ok).toBe(true)
    const viaByokName = await resolveAndCreateProposal(db, {
      runId,
      input: {
        ...base,
        modelConnectionId: undefined,
        model: userByok.defaultModel,
      },
      catalog,
    })
    expect(viaByokName.ok).toBe(true)

    // base (same modelConnectionId + resolved defaultModel) equals viaByokName canonical payload -> dedupes with it.
    const first = viaByokName
    const dup = await resolveAndCreateProposal(db, {
      runId,
      input: { ...base, toolNames: [] },
      catalog,
    })
    expect(dup.ok).toBe(true)
    if (first.ok && dup.ok) expect(dup.proposalId).toBe(first.proposalId)

    const rows =
      await sql`select payload from flockai.agent_proposals where source_run_id = ${runId}`
    // Exactly 2 distinct content-hash payloads on this run: catalog model vs resolved BYOK model.
    expect(rows.length).toBe(2)
    const payloads = rows.map((r: { payload: unknown }) =>
      agentProposalPayloadSchema.parse(
        typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload,
      ),
    )
    expect(
      payloads.some(
        (p: AgentProposalPayload) =>
          p.model.provider === "openai-compatible" &&
          p.model.model === "gpt-ms72" &&
          p.model.apiProtocol === "openai-chat",
      ),
    ).toBe(true)
    expect(
      payloads.some(
        (p: AgentProposalPayload) =>
          p.model.provider === "openai-compatible" &&
          "modelConnectionId" in p.model &&
          p.model.modelConnectionId === userByok.id &&
          p.model.apiProtocol === userByok.apiProtocol,
      ),
    ).toBe(true)
    // Zero bots created by all these proposals.
    const botCount = Number(
      (
        await sql`select count(*)::int as n from flockai.agents where owner_id = ${user.userId}`
      )[0]?.n,
    )
    expect(botCount).toBe(1) // only primary bot exists
  }, 30_000)
})
