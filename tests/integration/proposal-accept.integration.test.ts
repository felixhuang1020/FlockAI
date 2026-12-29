import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { openDatabase } from "@flockai/database"
import { createIm } from "@flockai/im"
import {
  type AgentProposal,
  acceptProposalResultSchema,
  agentRunListSchema,
  dismissProposalResultSchema,
  meSchema,
  type PlatformModelCatalogEntry,
  primaryEnsureResultSchema,
} from "@flockai/protocol"
import { SQL } from "bun"
import { createApp } from "../../apps/server/src/app"
import { readImConfig } from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { resolveAndCreateProposal } from "../../packages/database/src/agent-proposals"
import { acceptProposalRecord } from "../../packages/database/src/proposal-actions"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const masterSecret = "ms7-03-accept-master-secret-0123456789abcd"
const url = testDatabaseUrl()
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const im = createIm(db)
const auth = createAuth(
  db,
  origin,
  "ms7-03-accept-integration-secret-not-for-production",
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
    model: "cat-ms73-model",
    apiProtocol: "openai-chat",
    baseUrl: "http://127.0.0.1:59983/v1",
  },
]
const originalCatalog = process.env.AGENT_MODELS
process.env.AGENT_MODELS = JSON.stringify(catalog)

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
  if (body !== undefined) headers.set("Content-Type", "application/json")
  return app.request(
    new Request(new URL(path, origin), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  )
}

async function account(name: string) {
  const res = await auth.api.signUpEmail({
    body: {
      name,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Accept proposal pass 123!",
    },
    asResponse: true,
  })
  expect(res.status).toBe(200)
  const cookie =
    must(
      res.headers.getSetCookie().find((v) => v.includes("session_token=")),
    ).split(";")[0] ?? ""
  const me = meSchema.parse(
    await (await call("GET", "/api/v1/me", cookie)).json(),
  )
  return { cookie, actorId: me.actor.id, userId: me.user.id }
}

async function makeByok(cookie: string, model = "byok-ms73-model") {
  const res = await call("POST", "/api/v1/model-connections", cookie, {
    provider: "openai-compatible",
    apiProtocol: "openai-chat",
    label: "提案确认测试连接",
    baseUrl: "http://127.0.0.1:59984/v1",
    apiKey: "sk-ms73-accept-key-11223344",
    defaultModel: model,
  })
  expect(res.status).toBe(201)
  return (await res.json()) as {
    id: string
    apiProtocol: string
    defaultModel: string
  }
}

async function fixtureProposal(
  user: { cookie: string; actorId: string; userId: string },
  input: Record<string, unknown>,
) {
  const conn = await makeByok(
    user.cookie,
    `m-${crypto.randomUUID().slice(0, 6)}`,
  )
  const ensure = primaryEnsureResultSchema.parse(
    await (
      await call("POST", "/api/v1/agents/primary/ensure", user.cookie)
    ).json(),
  )
  const msgRes = await call(
    "POST",
    `/api/v1/conversations/${ensure.conversationId}/messages`,
    user.cookie,
    {
      clientMessageId: crypto.randomUUID(),
      text: `请提议 ${crypto.randomUUID().slice(0, 5)}`,
    },
  )
  const msg = (await msgRes.json()) as { id: string }
  const runId = must(
    (
      await sql`select id from flockai.agent_runs where trigger_message_id = ${msg.id} limit 1`
    )[0]?.id as string,
  )
  const mergedInput = { modelConnectionId: conn.id, ...input }
  const created = await resolveAndCreateProposal(db, {
    runId,
    input: mergedInput,
    catalog: [
      ...catalog,
      { provider: "openai-compatible", model: conn.defaultModel },
    ],
  })
  if (!created.ok)
    throw new Error(
      `Proposal creation failed: ${created.code} ${created.message}`,
    )
  return {
    proposalId: created.proposalId,
    runId,
    conn,
    primary: ensure,
    conversationId: ensure.conversationId,
  }
}

describe("MS7-03 proposal accept/dismiss endpoints and run summary", () => {
  test("concurrent accept creates exactly one normal bot atomically, idempotent replay, permissions/subset, createdByAgentId and run summary proposals", async () => {
    const user = await account("AcceptHappyOwner")
    const stranger = await account("AcceptStranger")

    const f = await fixtureProposal(user, {
      name: "会议记录助手",
      description: "整理会议纪要与待办",
      instructions: "把会议记录整理成清晰的待办列表",
      toolNames: ["text_stats"],
      starterPrompt: "请先整理本周会议待办",
    })
    const proposalBefore = (await (
      await call("GET", `/api/v1/agent-proposals/${f.proposalId}`, user.cookie)
    ).json()) as AgentProposal
    expect(proposalBefore.status).toBe("pending")
    expect(proposalBefore.payload.avatar).toBeDefined()

    // Non-owner read / accept / dismiss are all rejected with 404 and zero side effects.
    expect(
      (
        await call(
          "GET",
          `/api/v1/agent-proposals/${f.proposalId}`,
          stranger.cookie,
        )
      ).status,
    ).toBe(404)
    expect(
      (
        await call(
          "POST",
          `/api/v1/agent-proposals/${f.proposalId}/accept`,
          stranger.cookie,
          {},
        )
      ).status,
    ).toBe(404)
    expect(
      (
        await call(
          "POST",
          `/api/v1/agent-proposals/${f.proposalId}/dismiss`,
          stranger.cookie,
          {},
        )
      ).status,
    ).toBe(404)

    // 12 concurrent accept requests -> exactly one created:true, same bot/conversation everywhere.
    const responses = await Promise.all(
      Array.from({ length: 12 }, async () => {
        const res = await call(
          "POST",
          `/api/v1/agent-proposals/${f.proposalId}/accept`,
          user.cookie,
          {},
        )
        expect(res.status).toBe(200)
        return acceptProposalResultSchema.parse(await res.json())
      }),
    )
    expect(responses.filter((r) => r.created)).toHaveLength(1)
    const first = must(responses.find((r) => r.created))
    for (const r of responses) {
      expect(r.agent.id).toBe(first.agent.id)
      expect(r.conversationId).toBe(first.conversationId)
      expect(r.proposal.status).toBe("accepted")
      expect(r.proposal.createdAgentId).toBe(first.agent.id)
      expect(r.proposal.createdAgentName).toBe(r.agent.name)
    }
    expect(first.agent.isPrimary).toBe(false)

    // Run summary query exposes proposals with status and created bot name.
    const runsRes = await call(
      "GET",
      `/api/v1/conversations/${f.conversationId}/agent-runs`,
      user.cookie,
    )
    const runList = agentRunListSchema.parse(await runsRes.json())
    const summary = must(runList.items.find((item) => item.id === f.runId))
    expect(
      summary.proposals?.some(
        (p) =>
          p.id === f.proposalId &&
          p.status === "accepted" &&
          p.createdAgentName === first.agent.name,
      ),
    ).toBe(true)

    // DB columns: normal bot, provenance only, model apiProtocol preserved, avatar/color match preview.
    const botRows =
      await sql`select is_primary, created_by_agent_id, avatar, color from flockai.agents where id = ${first.agent.id}`
    expect(botRows[0]?.is_primary).toBe(false)
    expect(botRows[0]?.created_by_agent_id).toBe(f.primary.agent.id)
    expect(botRows[0]?.avatar).toBe(proposalBefore.payload.avatar)
    expect(botRows[0]?.color).toBe(proposalBefore.payload.color)

    if (first.agent.model.provider !== "openai-compatible")
      throw new Error("Expected BYOK model provider")
    expect(first.agent.model.modelConnectionId).toBe(f.conn.id)
    expect(first.agent.model.apiProtocol).toBe("openai-chat")

    // text_stats granted via normal permission table; zero runs and zero messages in new bot chat.
    const perms =
      await sql`select name from flockai.agent_tool_permissions where agent_id = ${first.agent.id}`
    expect(perms.map((p: { name: string }) => p.name)).toEqual(["text_stats"])
    const newRuns = Number(
      (
        await sql`select count(*)::int as n from flockai.agent_runs where agent_id = ${first.agent.id}`
      )[0]?.n,
    )
    const newMsgs = Number(
      (
        await sql`select count(*)::int as n from flockai.messages where conversation_id = ${first.conversationId}`
      )[0]?.n,
    )
    expect(newRuns).toBe(0)
    expect(newMsgs).toBe(0)

    // Accepted proposal cannot be dismissed afterwards; repeated GET shows accepted.
    expect(
      (
        await call(
          "POST",
          `/api/v1/agent-proposals/${f.proposalId}/dismiss`,
          user.cookie,
          {},
        )
      ).status,
    ).toBe(409)

    // Unchecked tools subset (empty selection) and non-whitelisted override entries never grant tools.
    const f2 = await fixtureProposal(user, {
      name: "无工具提案",
      description: "不开启文本统计",
      instructions: "只聊天",
      toolNames: ["text_stats"],
    })
    const acc2 = await call(
      "POST",
      `/api/v1/agent-proposals/${f2.proposalId}/accept`,
      user.cookie,
      {
        toolNames: ["propose_agent"],
      },
    )
    expect(acc2.status).toBe(200)
    const bot2 = acceptProposalResultSchema.parse(await acc2.json()).agent
    const perms2 =
      await sql`select name from flockai.agent_tool_permissions where agent_id = ${bot2.id}`
    expect(perms2).toHaveLength(0)
  }, 30_000)

  test("expired and dismissed proposals reject accept; repeated dismiss idempotent and never creates bots", async () => {
    const user = await account("ExpiryOwner")
    const fExp = await fixtureProposal(user, {
      name: "过期提案助手",
      description: "即将过期",
      instructions: "x",
    })
    await sql`update flockai.agent_proposals set expires_at = now() - interval '2 hours' where id = ${fExp.proposalId}`
    const readExp = (await (
      await call(
        "GET",
        `/api/v1/agent-proposals/${fExp.proposalId}`,
        user.cookie,
      )
    ).json()) as AgentProposal
    expect(readExp.status).toBe("expired")
    const accExp = await call(
      "POST",
      `/api/v1/agent-proposals/${fExp.proposalId}/accept`,
      user.cookie,
      {},
    )
    expect(accExp.status).toBe(409)
    expect(((await accExp.json()) as { code: string }).code).toBe(
      "PROPOSAL_EXPIRED",
    )
    const dbExp =
      await sql`select status from flockai.agent_proposals where id = ${fExp.proposalId}`
    expect(dbExp[0]?.status).toBe("expired")

    const fDis = await fixtureProposal(user, {
      name: "忽略测试助手",
      description: "用户忽略",
      instructions: "x",
    })
    const d1 = await call(
      "POST",
      `/api/v1/agent-proposals/${fDis.proposalId}/dismiss`,
      user.cookie,
      {},
    )
    expect(d1.status).toBe(200)
    expect(
      dismissProposalResultSchema.parse(await d1.json()).proposal.status,
    ).toBe("dismissed")
    const d2 = await call(
      "POST",
      `/api/v1/agent-proposals/${fDis.proposalId}/dismiss`,
      user.cookie,
      {},
    )
    expect(d2.status).toBe(200)
    const aDis = await call(
      "POST",
      `/api/v1/agent-proposals/${fDis.proposalId}/accept`,
      user.cookie,
      {},
    )
    expect(aDis.status).toBe(409)

    const botNames = await sql`
      select (configuration->>'name') as name from flockai.agents
      where owner_id = ${user.userId} and is_primary = false
    `
    expect(
      botNames.some(
        (r: { name: string }) =>
          r.name === "过期提案助手" || r.name === "忽略测试助手",
      ),
    ).toBe(false)
  }, 30_000)

  test("accept re-validates model connection availability (disabled/deleted -> reject, re-enable -> accept) and tool payload whitelist and catalog membership", async () => {
    const user = await account("RevalidateOwner")
    const f = await fixtureProposal(user, {
      name: "重验模型助手",
      description: "验证接受时复核",
      instructions: "x",
    })
    // Disable connection AFTER proposal creation -> accept rejected with 400 PROPOSAL_MODEL_NOT_ALLOWED and stays pending.
    await call("PATCH", `/api/v1/model-connections/${f.conn.id}`, user.cookie, {
      enabled: false,
    })
    const blocked = await call(
      "POST",
      `/api/v1/agent-proposals/${f.proposalId}/accept`,
      user.cookie,
      {},
    )
    expect(blocked.status).toBe(400)
    expect(((await blocked.json()) as { code: string }).code).toBe(
      "PROPOSAL_MODEL_NOT_ALLOWED",
    )
    const stillPending = (await (
      await call("GET", `/api/v1/agent-proposals/${f.proposalId}`, user.cookie)
    ).json()) as AgentProposal
    expect(stillPending.status).toBe("pending")
    expect(stillPending.createdAgentId).toBeNull()

    // Re-enable -> accept succeeds (proposal remained pending).
    await call("PATCH", `/api/v1/model-connections/${f.conn.id}`, user.cookie, {
      enabled: true,
    })
    const okNow = await call(
      "POST",
      `/api/v1/agent-proposals/${f.proposalId}/accept`,
      user.cookie,
      {},
    )
    expect(okNow.status).toBe(200)

    // Deleted connection after proposal -> rejected cleanly.
    const fDel = await fixtureProposal(user, {
      name: "连接已删助手",
      description: "连接删除测试",
      instructions: "x",
    })
    await sql`delete from flockai.model_connections where id = ${fDel.conn.id}`
    const delRes = await call(
      "POST",
      `/api/v1/agent-proposals/${fDel.proposalId}/accept`,
      user.cookie,
      {},
    )
    expect(delRes.status).toBe(400)
    expect(((await delRes.json()) as { code: string }).code).toBe(
      "PROPOSAL_MODEL_NOT_ALLOWED",
    )

    // SQL-tampered payload toolNames containing non-whitelist entry -> accept rejects 400 PROPOSAL_TOOL_NOT_ALLOWED.
    const fTool = await fixtureProposal(user, {
      name: "篡改工具助手",
      description: "篡改工具白名单",
      instructions: "x",
    })
    await sql`update flockai.agent_proposals set payload = jsonb_set(case when jsonb_typeof(payload) = 'string' then (payload #>> '{}')::jsonb else payload end, '{toolNames}', '["propose_agent"]'::jsonb) where id = ${fTool.proposalId}`
    const tamper = await call(
      "POST",
      `/api/v1/agent-proposals/${fTool.proposalId}/accept`,
      user.cookie,
      {},
    )
    expect(tamper.status).toBe(400)
    expect(((await tamper.json()) as { code: string }).code).toBe(
      "PROPOSAL_TOOL_NOT_ALLOWED",
    )

    // Catalog model proposal rejected when catalog no longer contains model at accept time.
    const fCat = await fixtureProposal(user, {
      modelConnectionId: undefined,
      model: "cat-ms73-model",
      name: "目录模型助手",
      description: "目录模型",
      instructions: "x",
    })
    const catOutcome = await acceptProposalRecord(
      db,
      fCat.proposalId,
      user.userId,
      [],
    )
    expect(catOutcome.status).toBe("rejected")
    if (catOutcome.status === "rejected")
      expect(catOutcome.code).toBe("PROPOSAL_MODEL_NOT_ALLOWED")
    const catStill =
      await sql`select status from flockai.agent_proposals where id = ${fCat.proposalId}`
    expect(catStill[0]?.status).toBe("pending")
  }, 30_000)
})
