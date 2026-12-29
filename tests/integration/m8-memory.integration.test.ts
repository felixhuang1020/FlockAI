import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import {
  createAgentRunStore,
  openDatabase,
  ownerDirectMemory,
} from "@flockai/database"
import { createIm } from "@flockai/im"
import {
  agentLimitsSchema,
  agentMemoryListSchema,
  agentMemoryNoteSchema,
  botChangeListSchema,
  meSchema,
  personaHistorySchema,
  primaryEnsureResultSchema,
  proposeBotChangeToolName,
} from "@flockai/protocol"
import { SQL } from "bun"
import { MockLanguageModelV4 } from "ai/test"
import { createApp } from "../../apps/server/src/app"
import { readImConfig } from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { createAgentWorker } from "../../apps/worker/src/worker"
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
  "m8-memory-primary-integration-secret-0123456789abcd",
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
      masterSecret: "m8-memory-master-secret-0123456789abcdef",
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
      toolName: proposeBotChangeToolName,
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

describe("M8 owner-controlled memory and persona", () => {
  test("private memory CRUD, isolation, quota, explicit opt-in and hard deletion", async () => {
    const owner = await account("MemoryOwner")
    const other = await account("MemoryOther")
    const primary = primaryEnsureResultSchema.parse(
      await (
        await call("POST", "/api/v1/agents/primary/ensure", owner.cookie)
      ).json(),
    )
    const otherBot = primaryEnsureResultSchema.parse(
      await (
        await call("POST", "/api/v1/agents/primary/ensure", other.cookie)
      ).json(),
    )
    const path = `/api/v1/agents/${primary.agent.id}/memory`
    const scope = {
      agentId: primary.agent.id,
      actorId: owner.actorId,
      conversationId: primary.conversationId,
    }
    expect(
      agentMemoryListSchema.parse(
        await (await call("GET", path, owner.cookie)).json(),
      ),
    ).toEqual({ enabled: false, items: [] })
    expect((await call("GET", path, other.cookie)).status).toBe(404)
    expect(
      (await call("POST", `${path}/notes`, other.cookie, { text: "foreign" }))
        .status,
    ).toBe(404)
    const created = agentMemoryNoteSchema.parse(
      await (
        await call("POST", `${path}/notes`, owner.cookie, {
          text: "private preference",
        })
      ).json(),
    )
    expect(await ownerDirectMemory(db, scope)).toEqual([])
    expect(
      (await call("PATCH", path, owner.cookie, { enabled: true })).status,
    ).toBe(200)
    expect(await ownerDirectMemory(db, scope)).toEqual(["private preference"])
    const group = must(
      await im.startGroup(
        owner.actorId,
        "group without private notes",
        [],
        [primary.agent.actorId],
        true,
      ),
    )
    expect(
      await ownerDirectMemory(db, { ...scope, conversationId: group.id }),
    ).toEqual([])
    const groupMessage = await call(
      "POST",
      `/api/v1/conversations/${group.id}/messages`,
      owner.cookie,
      {
        clientMessageId: crypto.randomUUID(),
        text: "group question",
        mentionActorIds: [primary.agent.actorId],
        runMode: "smart",
      },
    )
    expect(groupMessage.status).toBe(200)
    const groupTrigger = (await groupMessage.json()) as { id: string }
    const groupRun =
      await sql`select id from flockai.agent_runs where trigger_message_id = ${groupTrigger.id}`
    const groupClaim = await store.claim(
      must(groupRun[0]?.id as string),
      60000,
      agentLimitsSchema.parse({}),
    )
    if (groupClaim.status !== "claimed") throw new Error("Expected group claim")
    expect(await store.memory(groupClaim.claim)).toEqual([])
    expect(await store.changeAvailable(groupClaim.claim)).toBe(false)
    expect(
      (
        await store.proposeChange(groupClaim.claim, {
          kind: "memory",
          text: "group bypass",
        })
      ).ok,
    ).toBe(false)
    await store.finish(groupClaim.claim, { output: "group reply" })

    expect(
      await ownerDirectMemory(db, { ...scope, actorId: other.actorId }),
    ).toEqual([])
    expect(
      await ownerDirectMemory(db, {
        ...scope,
        conversationId: otherBot.conversationId,
      }),
    ).toEqual([])
    expect(
      (
        await call("PATCH", `${path}/notes/${created.id}`, other.cookie, {
          text: "tamper",
        })
      ).status,
    ).toBe(404)
    expect(
      (
        await call(
          "DELETE",
          `/api/v1/agents/${otherBot.agent.id}/memory/notes/${created.id}`,
          other.cookie,
        )
      ).status,
    ).toBe(404)
    expect(
      (
        await call("PATCH", `${path}/notes/${created.id}`, owner.cookie, {
          text: "updated",
        })
      ).status,
    ).toBe(200)
    expect(await ownerDirectMemory(db, scope)).toEqual(["updated"])
    expect(
      (await call("DELETE", `${path}/notes/${created.id}`, owner.cookie))
        .status,
    ).toBe(200)
    expect(await ownerDirectMemory(db, scope)).toEqual([])
    expect(
      (
        await sql`select id from flockai.agent_memory_notes where id = ${created.id}`
      ).length,
    ).toBe(0)
    const results = await Promise.all(
      Array.from({ length: 35 }, (_, i) =>
        call("POST", `${path}/notes`, owner.cookie, { text: `note ${i}` }),
      ),
    )
    expect(results.filter((r) => r.status === 201)).toHaveLength(32)
    expect(results.filter((r) => r.status === 409)).toHaveLength(3)
    expect(
      (await call("PATCH", path, owner.cookie, { enabled: false })).status,
    ).toBe(200)
    expect(await ownerDirectMemory(db, scope)).toEqual([])
  }, 40_000)

  test("proposals only draft, lease checked, concurrent accept once, history rollback and stale conflict", async () => {
    const owner = await account("ChangeOwner")
    const other = await account("ChangeOther")
    const primary = primaryEnsureResultSchema.parse(
      await (
        await call("POST", "/api/v1/agents/primary/ensure", owner.cookie)
      ).json(),
    )
    const path = `/api/v1/agents/${primary.agent.id}`
    await call("PATCH", `${path}/memory`, owner.cookie, { enabled: true })
    async function claim(mode: "quick" | "smart" = "smart") {
      const sent = await call(
        "POST",
        `/api/v1/conversations/${primary.conversationId}/messages`,
        owner.cookie,
        {
          clientMessageId: crypto.randomUUID(),
          text: "memory change",
          runMode: mode,
        },
      )
      expect(sent.status).toBe(200)
      const message = (await sent.json()) as { id: string }
      const rows =
        await sql`select id from flockai.agent_runs where trigger_message_id = ${message.id}`
      const result = await store.claim(
        must(rows[0]?.id as string),
        60_000,
        agentLimitsSchema.parse({}),
      )
      if (result.status !== "claimed") throw new Error("Expected claim")
      return result.claim
    }
    const first = await claim()
    expect(await store.changeAvailable(first)).toBe(true)
    expect(
      (
        await store.proposeChange(
          { ...first, leaseId: crypto.randomUUID() },
          { kind: "memory", text: "invalid" },
        )
      ).ok,
    ).toBe(false)
    const suggested = await store.proposeChange(first, {
      kind: "memory",
      text: "confirmed only",
    })
    if (!suggested.ok) throw new Error("Expected proposal")
    expect(
      await store.proposeChange(first, {
        kind: "memory",
        text: "confirmed only",
      }),
    ).toEqual(suggested)
    expect(
      agentMemoryListSchema.parse(
        await (await call("GET", `${path}/memory`, owner.cookie)).json(),
      ).items,
    ).toHaveLength(0)
    const acceptPath = `${path}/change-proposals/${suggested.proposalId}/accept`
    expect((await call("POST", acceptPath, owner.cookie, {})).status).toBe(409)
    expect(await store.finish(first, { output: "Awaiting confirmation" })).toBe(
      true,
    )
    expect(
      (await call("GET", `${path}/change-proposals`, other.cookie)).status,
    ).toBe(404)
    expect((await call("POST", acceptPath, other.cookie, {})).status).toBe(404)
    expect(
      botChangeListSchema.parse(
        await (
          await call("GET", `${path}/change-proposals`, owner.cookie)
        ).json(),
      ).items,
    ).toHaveLength(1)
    const accepted = await Promise.all(
      Array.from({ length: 5 }, () =>
        call("POST", acceptPath, owner.cookie, {}),
      ),
    )
    expect(accepted.every((r) => r.status === 200)).toBe(true)
    expect(
      agentMemoryListSchema.parse(
        await (await call("GET", `${path}/memory`, owner.cookie)).json(),
      ).items,
    ).toHaveLength(1)
    expect(
      (
        await sql`select text from flockai.bot_change_proposals where id = ${suggested.proposalId}`
      )[0]?.text,
    ).toBeNull()
    const second = await claim()
    expect(await store.memory(second)).toEqual(["confirmed only"])
    const persona = await store.proposeChange(second, {
      kind: "persona",
      text: "new controlled persona",
    })
    if (!persona.ok) throw new Error("Expected persona proposal")
    expect(
      await store.finish(second, { output: "Awaiting confirmation" }),
    ).toBe(true)
    const historyPath = `${path}/persona-history`
    expect(
      personaHistorySchema.parse(
        await (await call("GET", historyPath, owner.cookie)).json(),
      ).instructions,
    ).toBe(primary.agent.instructions)
    expect(
      (
        await call(
          "POST",
          `${path}/change-proposals/${persona.proposalId}/accept`,
          owner.cookie,
          {},
        )
      ).status,
    ).toBe(200)
    const history = personaHistorySchema.parse(
      await (await call("GET", historyPath, owner.cookie)).json(),
    )
    expect(history.instructions).toBe("new controlled persona")
    expect(history.items[0]?.instructions).toBe(primary.agent.instructions)
    const staleClaim = await claim()
    const stale = await store.proposeChange(staleClaim, {
      kind: "persona",
      text: "stale",
    })
    if (!stale.ok) throw new Error("Expected stale proposal")
    expect(
      await store.finish(staleClaim, { output: "Awaiting confirmation" }),
    ).toBe(true)
    const rollbackPath = `${historyPath}/${must(history.items[0]?.id)}/rollback`
    expect((await call("POST", rollbackPath, other.cookie, {})).status).toBe(
      404,
    )
    expect((await call("POST", rollbackPath, owner.cookie, {})).status).toBe(
      200,
    )
    expect(
      (
        await call(
          "POST",
          `${path}/change-proposals/${stale.proposalId}/accept`,
          owner.cookie,
          {},
        )
      ).status,
    ).toBe(409)
    expect(
      (
        await call(
          "POST",
          `${path}/change-proposals/${stale.proposalId}/dismiss`,
          owner.cookie,
          {},
        )
      ).status,
    ).toBe(200)
    expect(
      personaHistorySchema.parse(
        await (await call("GET", historyPath, owner.cookie)).json(),
      ).instructions,
    ).toBe(primary.agent.instructions)
    const quick = await claim("quick")
    expect(await store.changeAvailable(quick)).toBe(false)
    expect(
      (
        await store.proposeChange(quick, {
          kind: "persona",
          text: "quick bypass",
        })
      ).ok,
    ).toBe(false)
    await store.finish(quick, { output: "quick" })
  }, 40_000)

  test("worker offers propose_bot_change in the owner direct chat only, and the confirmed note reaches the next run", async () => {
    const owner = await account("ChangeWorkerOwner")
    const primary = primaryEnsureResultSchema.parse(
      await (
        await call("POST", "/api/v1/agents/primary/ensure", owner.cookie)
      ).json(),
    )
    const agentPath = `/api/v1/agents/${primary.agent.id}`
    expect(
      (
        await call("PATCH", `${agentPath}/memory`, owner.cookie, {
          enabled: true,
        })
      ).status,
    ).toBe(200)

    const mock = new MockLanguageModelV4({
      doStream: [
        toolCallStream("call-memory", { kind: "memory", text: "偏好简短回答" }),
        textStream("已记录建议，等待确认。"),
        textStream("群聊里不记录私人便签。"),
      ].map((parts) => ({
        stream: new ReadableStream({
          start(s) {
            for (const p of parts) s.enqueue(p)
            s.close()
          },
        }),
      })) as never,
    })

    const worker = createAgentWorker({
      store,
      redisUrl,
      limits: agentLimitsSchema.parse({ timeoutMs: 15_000 }),
      resolveModel: (_selection, ctx) => {
        if (ctx?.agentId !== primary.agent.id)
          throw new Error("Skip unrelated run")
        return mock
      },
      prefix: `flockai-m8-worker-${crypto.randomUUID()}`,
    })

    async function settle(runId: string) {
      const deadline = Date.now() + 20_000
      for (;;) {
        const view = await store.view(runId, owner.actorId)
        if (view && ["completed", "failed", "cancelled"].includes(view.state))
          return view
        if (Date.now() > deadline)
          throw new Error(`Run ${runId} timed out in state ${view?.state}`)
        await Bun.sleep(50)
      }
    }

    try {
      await worker.ready()

      const direct = await call(
        "POST",
        `/api/v1/conversations/${primary.conversationId}/messages`,
        owner.cookie,
        {
          clientMessageId: crypto.randomUUID(),
          text: "记住我偏好简短回答",
          runMode: "smart",
        },
      )
      expect(direct.status).toBe(200)
      const directMessage = (await direct.json()) as { id: string }
      const directRun = must(
        (
          await sql`select id from flockai.agent_runs where trigger_message_id = ${directMessage.id}`
        )[0]?.id as string,
      )
      await store.pendingJobs()
      const settled = await settle(directRun)
      expect(settled.state).toBe("completed")

      // The model really received the proposal tool in the owner's direct chat.
      expect(
        (mock.doStreamCalls[0]?.tools ?? []).map((tool) => tool.name),
      ).toContain(proposeBotChangeToolName)
      // The tool call is audited, which is what the timeline card keys on.
      const audited = settled.tools?.find(
        (tool) => tool.name === proposeBotChangeToolName,
      )
      expect(audited?.state).toBe("completed")

      const proposals = botChangeListSchema.parse(
        await (
          await call("GET", `${agentPath}/change-proposals`, owner.cookie)
        ).json(),
      )
      expect(proposals.items).toHaveLength(1)
      expect(proposals.items[0]?.text).toBe("偏好简短回答")
      // A proposal alone never writes the note.
      expect(
        agentMemoryListSchema.parse(
          await (await call("GET", `${agentPath}/memory`, owner.cookie)).json(),
        ).items,
      ).toHaveLength(0)

      expect(
        (
          await call(
            "POST",
            `${agentPath}/change-proposals/${must(proposals.items[0]?.id)}/accept`,
            owner.cookie,
            {},
          )
        ).status,
      ).toBe(200)
      const memory = agentMemoryListSchema.parse(
        await (await call("GET", `${agentPath}/memory`, owner.cookie)).json(),
      )
      expect(memory.items.map((note) => note.text)).toEqual(["偏好简短回答"])
      expect(
        await ownerDirectMemory(db, {
          agentId: primary.agent.id,
          actorId: owner.actorId,
          conversationId: primary.conversationId,
        }),
      ).toEqual(["偏好简短回答"])

      // The same bot must not receive the tool in a group chat.
      const group = must(
        await im.startGroup(
          owner.actorId,
          "变更提案群聊",
          [],
          [primary.agent.actorId],
          true,
        ),
      )
      const groupMessage = await call(
        "POST",
        `/api/v1/conversations/${group.id}/messages`,
        owner.cookie,
        {
          clientMessageId: crypto.randomUUID(),
          text: "群聊里请记住我偏好简短回答",
          mentionActorIds: [primary.agent.actorId],
          runMode: "smart",
        },
      )
      expect(groupMessage.status).toBe(200)
      const groupTrigger = (await groupMessage.json()) as { id: string }
      const groupRun = must(
        (
          await sql`select id from flockai.agent_runs where trigger_message_id = ${groupTrigger.id}`
        )[0]?.id as string,
      )
      await store.pendingJobs()
      expect((await settle(groupRun)).state).toBe("completed")
      expect(
        (mock.doStreamCalls.at(-1)?.tools ?? []).map((tool) => tool.name),
      ).not.toContain(proposeBotChangeToolName)
      expect(
        (
          await sql`select id from flockai.bot_change_proposals where run_id = ${groupRun}`
        ).length,
      ).toBe(0)
    } finally {
      await worker.close()
    }
  }, 60_000)
})
