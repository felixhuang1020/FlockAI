import { afterAll, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import {
  createAgentChatView,
  createAgentDirectory,
  createAgentRunStore,
  openDatabase,
} from "@flockai/database"
import { createIm } from "@flockai/im"
import {
  type AgentRunSummary,
  agentLimitsSchema,
  meSchema,
  type SocketOutput,
  socketOutputSchema,
} from "@flockai/protocol"
import {
  createToolRegistry,
  defineTool,
  textStats,
  textStatsInput,
  textStatsName,
  textStatsOutput,
  textStatsTool,
} from "@flockai/tools"
import { websocket } from "@hono/bun"
import { MockLanguageModelV4 } from "ai/test"
import { SQL } from "bun"
import { createApp } from "../../apps/server/src/app"
import { readImConfig } from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const url = testDatabaseUrl()
const redis = URL.parse(process.env.TEST_REDIS_URL ?? "")
if (
  redis?.protocol !== "redis:" ||
  !["127.0.0.1", "localhost", "[::1]"].includes(redis.hostname) ||
  redis.username ||
  redis.password
)
  throw new Error(
    "TEST_REDIS_URL must target a dedicated loopback Redis instance",
  )
const redisUrl = redis.href

const sideEffectTool = defineTool({
  name: "draft_action",
  label: "草稿动作",
  description:
    "Side-effecting draft action used to verify confirmation policy.",
  risk: "side-effect",
  timeoutMs: 1000,
  idempotent: false,
  inputSchema: textStatsInput,
  outputSchema: textStatsOutput,
  execute: (input) => textStats(input),
})
const registry = createToolRegistry([textStatsTool, sideEffectTool])
const createdGroups: string[] = []
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const auth = createAuth(
  db,
  origin,
  "m6-group-integration-secret-never-for-production",
)
const im = createIm(db, { toolRegistry: registry })
const store = createAgentRunStore(db, { toolRegistry: registry })
const views = createAgentChatView(db, { toolRegistry: registry })
const directory = createAgentDirectory(db)
const limits = readImConfig({ IM_WRITES_PER_MINUTE: "500" })
const realtime = createRealtime({ auth, db, im, appOrigin: origin, limits })

const savedModels = process.env.AGENT_MODELS
process.env.AGENT_MODELS = JSON.stringify([
  { provider: "mock", model: "local" },
])
const app = createApp(
  origin,
  async () => {},
  { auth, db },
  { im, realtime, limits },
)
if (savedModels === undefined) delete process.env.AGENT_MODELS
else process.env.AGENT_MODELS = savedModels

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: app.fetch,
  websocket,
})

afterAll(async () => {
  for (const id of createdGroups) {
    const active = await sql<
      { id: string; actorId: string }[]
    >`select id, actor_id as "actorId" from flockai.agent_runs where conversation_id = ${id} and state in ('queued', 'running')`
    for (const run of active) {
      await store.cancel(run.id, run.actorId, {}).catch(() => false)
    }
  }
  realtime.stop()
  await server.stop(true)
  await Promise.all([close(), sql.close()])
})

function call(
  method: string,
  path: string,
  cookie?: string,
  body?: unknown,
  requestOrigin = origin,
) {
  const headers = new Headers({ Origin: requestOrigin })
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

type Account = { cookie: string; actorId: string; userId: string }

async function account(name: string): Promise<Account> {
  const response = await auth.api.signUpEmail({
    body: {
      name: `${name}-${crypto.randomUUID().slice(0, 6)}`,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Isolated M6 password!",
    },
    asResponse: true,
  })
  expect(response.status).toBe(200)
  const signed = response.headers
    .getSetCookie()
    .find((value) => value.includes("session_token="))
    ?.split(";")[0]
  if (!signed) throw new Error("Missing authentication cookie")
  const me = meSchema.parse(
    await (await call("GET", "/api/v1/me", signed)).json(),
  )
  return { cookie: signed, actorId: me.actor.id, userId: me.user.id }
}

async function befriend(a: Account, b: Account) {
  const request = await im.requestFriend(a.actorId, b.actorId)
  if (!request) throw new Error("Friend request failed")
  await im.respondToFriend(request.id, b.actorId, "accepted")
}

async function makeAgent(owner: Account, name: string, textStats = false) {
  const response = await call("POST", "/api/v1/agents", owner.cookie, {
    name: `${name}-${crypto.randomUUID().slice(0, 5)}`,
    instructions: "Only answer when explicitly mentioned in this group.",
    model: { provider: "mock", model: "local" },
    avatar: "orbit",
    textStats,
  })
  expect(response.status).toBe(201)
  return (await response.json()) as {
    id: string
    actorId: string
    name: string
    enabled: boolean
  }
}

async function makeGroup(
  owner: Account,
  peers: { actorId: string }[],
  agents: { actorId: string }[] = [],
) {
  const response = await call("POST", "/api/v1/conversations", owner.cookie, {
    type: "group",
    title: `M6 群 ${crypto.randomUUID().slice(0, 5)}`,
    peerActorIds: peers.map(({ actorId }) => actorId),
    agentActorIds: agents.map(({ actorId }) => actorId),
    ...(agents.length ? { agentDataNoticeAccepted: true } : {}),
  })
  expect(response.status).toBe(201)
  const group = (await response.json()) as { id: string }
  createdGroups.push(group.id)
  return group
}

function sendGroup(
  id: string,
  sender: Account,
  text: string,
  extra: Record<string, unknown> = {},
) {
  return call("POST", `/api/v1/conversations/${id}/messages`, sender.cookie, {
    clientMessageId: crypto.randomUUID(),
    text,
    ...extra,
  })
}

async function groupRuns(viewer: Account, id: string) {
  const response = await call(
    "GET",
    `/api/v1/conversations/${id}/agent-runs`,
    viewer.cookie,
  )
  expect(response.status).toBe(200)
  return (await response.json()) as { items: AgentRunSummary[] }
}

async function flushAll() {
  await im.flushOutbox(realtime.publish)
  await views.flush(
    async ({ id, occurredAt, runId, conversationId, memberIds }) => {
      const payload = await views.summaryById(runId)
      if (payload)
        await realtime.publish(
          {
            version: 1,
            eventId: id,
            occurredAt: occurredAt.toISOString(),
            conversationId,
            type: "agent.run.updated",
            payload,
          },
          memberIds,
        )
    },
  )
}

const BunWebSocket = WebSocket as typeof WebSocket & {
  new (url: string, options: Bun.WebSocketOptions): WebSocket
}

function connect(cookie: string) {
  const socket = new BunWebSocket(`ws://127.0.0.1:${server.port}/api/v1/ws`, {
    headers: { Origin: origin, Cookie: cookie },
  })
  const frames: SocketOutput[] = []
  socket.addEventListener("message", (event) => {
    frames.push(socketOutputSchema.parse(JSON.parse(event.data)))
  })
  async function waitFor(predicate: (frame: SocketOutput) => boolean) {
    for (let i = 0; i < 200; i++) {
      const frame = frames.find(predicate)
      if (frame) return frame
      await Bun.sleep(10)
    }
    throw new Error("Expected WebSocket frame did not arrive")
  }
  async function subscribe(conversationId: string) {
    socket.send(
      JSON.stringify({ type: "hello", capabilities: ["group-im", "agent-dm"] }),
    )
    const requestId = crypto.randomUUID()
    socket.send(
      JSON.stringify({ type: "subscribe", conversationId, requestId }),
    )
    await waitFor(
      (frame) => frame.type === "subscribed" && frame.requestId === requestId,
    )
  }
  return { socket, frames, waitFor, subscribe }
}

function bySeq(
  runs: AgentRunSummary[],
  history: { id: string; seq: string }[],
) {
  const seq = new Map(history.map((m) => [m.id, BigInt(m.seq)]))
  return [...runs].sort((a, b) => {
    const left = seq.get(a.triggerMessageId) ?? 0n
    const right = seq.get(b.triggerMessageId) ?? 0n
    return left < right ? -1 : left > right ? 1 : 0
  })
}

test("group membership admits only own enabled Agents with data notice and keeps Agent roles member", async () => {
  const [alice, bob] = await Promise.all([
    account("M6 Owner"),
    account("M6 Peer"),
  ])
  await befriend(alice, bob)
  const a1 = await makeAgent(alice, "Alpha")
  const a2 = await makeAgent(alice, "Beta")
  const b1 = await makeAgent(bob, "BobsBot")
  const b2 = await makeAgent(bob, "BobsSecond")
  const archived = await makeAgent(alice, "Archived")
  await directory.archive(alice.userId, archived.id)

  expect(
    (
      await call("POST", "/api/v1/conversations", alice.cookie, {
        type: "group",
        title: "No notice",
        agentActorIds: [a1.actorId],
      })
    ).status,
  ).toBe(400)
  expect(
    (
      await call("POST", "/api/v1/conversations", alice.cookie, {
        type: "group",
        title: "Foreign Agent",
        agentActorIds: [b1.actorId],
        agentDataNoticeAccepted: true,
      })
    ).status,
  ).toBe(403)
  expect(await im.startGroup(alice.actorId, "Legacy", [a1.actorId])).toBeNull()

  const { id } = await makeGroup(alice, [bob], [a1, a2])
  const detail = await (
    await call("GET", `/api/v1/conversations/${id}`, alice.cookie)
  ).json()
  expect(detail.conversation.agentCount).toBe(2)
  expect(
    detail.members.filter((m: { agent?: unknown }) => m.agent),
  ).toHaveLength(2)
  for (const member of detail.members) {
    if (member.agent) expect(member.role).toBe("member")
  }
  const listed = await (
    await call("GET", "/api/v1/conversations?scope=all", bob.cookie)
  ).json()
  expect(
    listed.items.find((c: { id: string }) => c.id === id)?.agentCount,
  ).toBe(2)

  expect(
    (
      await call("POST", `/api/v1/conversations/${id}/members`, bob.cookie, {
        actorId: b1.actorId,
      })
    ).status,
  ).toBe(400)
  expect(
    (
      await call("POST", `/api/v1/conversations/${id}/members`, alice.cookie, {
        actorId: b2.actorId,
        agentDataNoticeAccepted: true,
      })
    ).status,
  ).toBe(403)
  expect(
    (
      await call("POST", `/api/v1/conversations/${id}/members`, bob.cookie, {
        actorId: b1.actorId,
        agentDataNoticeAccepted: true,
      })
    ).status,
  ).toBe(200)
  expect(
    (
      await call(
        "PATCH",
        `/api/v1/conversations/${id}/members/${b1.actorId}`,
        alice.cookie,
        { role: "admin" },
      )
    ).status,
  ).toBe(403)
  expect(
    (
      await call("POST", `/api/v1/conversations/${id}/members`, alice.cookie, {
        actorId: archived.actorId,
        agentDataNoticeAccepted: true,
      })
    ).status,
  ).toBe(409)

  await directory.archive(bob.userId, b1.id)
  const blocked = await sendGroup(id, alice, "请勿响应", {
    mentionActorIds: [b1.actorId],
  })
  expect(blocked.status).toBe(409)
  expect((await blocked.json()).code).toBe("AGENT_ARCHIVED")
  const history = await (
    await call("GET", `/api/v1/conversations/${id}/messages`, alice.cookie)
  ).json()
  expect(history.items).toHaveLength(0)
})

test("structured @mention only triggers mentioned Agents once, persists mention IDs and rejects conflicts", async () => {
  const [alice, bob] = await Promise.all([
    account("M6 Alice"),
    account("M6 Bob"),
  ])
  await befriend(alice, bob)
  const a1 = await makeAgent(alice, "A1")
  const a2 = await makeAgent(alice, "A2")
  const { id } = await makeGroup(alice, [bob], [a1, a2])

  const plain = await sendGroup(id, alice, `@${a1.name} 纯文本提及`)
  expect(plain.status).toBe(200)
  const humanMention = await sendGroup(id, alice, "请 Bob 看一下", {
    mentionActorIds: [bob.actorId, bob.actorId],
  })
  expect(humanMention.status).toBe(200)
  const humanBody = await humanMention.json()
  expect(humanBody.mentionActorIds).toEqual([bob.actorId])
  expect((await groupRuns(bob, id)).items).toHaveLength(0)

  const outsider = await account("M6 Outsider")
  const invalidMention = await sendGroup(id, alice, "越权提及", {
    mentionActorIds: [outsider.actorId],
  })
  expect(invalidMention.status).toBe(400)
  expect((await invalidMention.json()).code).toBe("MENTION_NOT_VISIBLE")

  const clientMessageId = crypto.randomUUID()
  const payload = {
    clientMessageId,
    text: "协作处理这个问题",
    mentionActorIds: [a1.actorId, a2.actorId, a1.actorId],
  }
  const [r0, r1] = await Promise.all([
    call("POST", `/api/v1/conversations/${id}/messages`, alice.cookie, payload),
    call("POST", `/api/v1/conversations/${id}/messages`, alice.cookie, payload),
  ])
  expect(r0.status).toBe(200)
  expect(r1.status).toBe(200)
  const body1 = await r0.json()
  const body2 = await r1.json()
  expect(body1.id).toBe(body2.id)
  expect(body1.mentionActorIds).toEqual([a1.actorId, a2.actorId].sort())

  const conflict = await call(
    "POST",
    `/api/v1/conversations/${id}/messages`,
    alice.cookie,
    { ...payload, mentionActorIds: [a1.actorId] },
  )
  expect(conflict.status).toBe(409)

  const runs = (await groupRuns(alice, id)).items
  const forTrigger = runs.filter((run) => run.triggerMessageId === body1.id)
  expect(forTrigger).toHaveLength(2)
  expect(new Set(forTrigger.map((r) => r.agentId))).toEqual(
    new Set([a1.id, a2.id]),
  )
  expect(forTrigger.every((run) => run.triggerActorId === alice.actorId)).toBe(
    true,
  )

  await sendGroup(id, bob, "普通群消息不触发")
  expect((await groupRuns(bob, id)).items.length).toBe(runs.length)
  const storedMentions = await sql`
    select actor_id from flockai.message_mentions where message_id = ${body1.id}
  `
  expect(storedMentions).toHaveLength(2)
})

test("same Agent serializes per conversation while distinct Agents run concurrently and AI replies never auto-trigger", async () => {
  const [alice, bob] = await Promise.all([
    account("M6 Serial A"),
    account("M6 Serial B"),
  ])
  await befriend(alice, bob)
  const a1 = await makeAgent(alice, "SerialOne")
  const a2 = await makeAgent(bob, "SerialTwo")
  const { id } = await makeGroup(alice, [bob], [a1])
  expect(
    await im.changeMember(id, bob.actorId, a2.actorId, "invite", {
      noticeAccepted: true,
    }),
  ).toBe("ok")
  const limits8 = agentLimitsSchema.parse({ concurrency: 8 })

  await sendGroup(id, alice, "第一条", {
    mentionActorIds: [a1.actorId, a2.actorId],
  })
  await sendGroup(id, alice, "第二条只给 A1", {
    mentionActorIds: [a1.actorId],
  })
  const runs = (await groupRuns(alice, id)).items
  expect(runs).toHaveLength(3)
  const history = await im.history(id, alice.actorId, {}, 20)
  const ordered = bySeq(runs, history?.items ?? [])
  const a1List = ordered.filter((r) => r.agentId === a1.id)
  const a2List = ordered.filter((r) => r.agentId === a2.id)
  const firstA1 = a1List[0]
  const secondA1 = a1List[1]
  const firstA2 = a2List[0]
  if (!firstA1 || !secondA1 || !firstA2)
    throw new Error("Missing expected runs")

  const claim1 = await store.claim(firstA1.id, 5000, limits8)
  expect(claim1.status).toBe("claimed")
  expect((await store.claim(secondA1.id, 5000, limits8)).status).toBe("busy")
  const claimOther = await store.claim(firstA2.id, 5000, limits8)
  expect(claimOther.status).toBe("claimed")
  if (claim1.status !== "claimed" || claimOther.status !== "claimed") return

  expect(
    await store.finish(claimOther.claim, {
      output: `@${a1.name} 请接手这个任务`,
    }),
  ).toBe(true)
  const afterOther = (await groupRuns(alice, id)).items
  expect(
    afterOther.filter(
      (r) => r.triggerMessageId === claimOther.run.resultMessageId,
    ),
  ).toHaveLength(0)
  await store.cancel(secondA1.id, alice.actorId, {
    viewerUserId: alice.userId,
  })
  expect(await store.finish(claim1.claim, { output: "A1 第一轮答案" })).toBe(
    true,
  )
  await sendGroup(id, bob, "继续追问 A1", { mentionActorIds: [a1.actorId] })
  const followUp = (await groupRuns(bob, id)).items.find(
    (r) => r.state === "queued" && r.triggerActorId === bob.actorId,
  )
  if (!followUp) throw new Error("Missing follow-up run")
  const claim2 = await store.claim(followUp.id, 5000, limits8)
  expect(claim2.status).toBe("claimed")
  if (claim2.status !== "claimed") return
  const ctx = await store.context(claim2.claim)
  expect(
    ctx?.some((row) => row.text === "A1 第一轮答案" && row.assistant),
  ).toBe(true)
  expect(ctx?.[ctx.length - 1]).toMatchObject({
    text: "继续追问 A1",
    own: true,
    assistant: false,
  })
  expect(
    ctx?.some(
      (row) =>
        "senderName" in row &&
        row.text === "第一条" &&
        row.own === false &&
        row.assistant === false,
    ),
  ).toBe(true)
  await store.cancel(followUp.id, bob.actorId, {
    viewerUserId: bob.userId,
  })

  const bobHistory = await im.history(id, bob.actorId, {}, 20)
  expect(
    bobHistory?.items.filter((m) => m.senderActorId === a1.actorId),
  ).toHaveLength(1)
  const bobRuns = (await groupRuns(bob, id)).items
  expect(bobRuns.find((r) => r.id === firstA1.id)?.resultMessageId).toBe(
    bobHistory?.items.find((m) => m.senderActorId === a1.actorId)?.id,
  )
})

test("context and run visibility respect the intersection of trigger and Agent join boundaries", async () => {
  const [alice, bob, carol] = await Promise.all([
    account("M6 Boundary A"),
    account("M6 Boundary B"),
    account("M6 Boundary C"),
  ])
  await befriend(alice, bob)
  await befriend(alice, carol)
  const a1 = await makeAgent(alice, "BoundedBot")

  const { id } = await makeGroup(alice, [bob], [])
  await sendGroup(id, alice, "Agent 加入前的秘密")
  await sendGroup(id, bob, "Bob 重新入群前的发言")
  expect(
    await im.changeMember(id, alice.actorId, a1.actorId, "invite", {
      noticeAccepted: true,
    }),
  ).toBe("ok")
  await sendGroup(id, alice, "Agent 可见的群上下文")
  await sendGroup(id, alice, "请 A1 回答", { mentionActorIds: [a1.actorId] })
  const firstRun = (await groupRuns(alice, id)).items[0]
  if (!firstRun) throw new Error("Missing boundary run")
  const limitsDefault = agentLimitsSchema.parse({})
  const c1 = await store.claim(firstRun.id, 5000, limitsDefault)
  expect(c1.status).toBe("claimed")
  if (c1.status !== "claimed") return
  const context1 = await store.context(c1.claim)
  expect(context1?.map((row) => row.text)).toEqual([
    "Agent 可见的群上下文",
    "请 A1 回答",
  ])
  expect(context1?.[1]).toMatchObject({
    own: true,
    senderName: expect.any(String),
  })
  await store.cancel(firstRun.id, alice.actorId, { viewerUserId: alice.userId })

  await im.changeMember(id, alice.actorId, bob.actorId, "remove")
  await sendGroup(id, alice, "Bob 离群期间的内部讨论")
  await im.changeMember(id, alice.actorId, bob.actorId, "invite")
  await sendGroup(id, bob, "我回来后的问题", {
    mentionActorIds: [a1.actorId],
  })
  const runsNow = (await groupRuns(bob, id)).items
  const bobRun = runsNow.find((run) => run.triggerActorId === bob.actorId)
  if (!bobRun) throw new Error("Missing Bob trigger run")
  const c2 = await store.claim(bobRun.id, 5000, limitsDefault)
  expect(c2.status).toBe("claimed")
  if (c2.status !== "claimed") return
  const context2 = await store.context(c2.claim)
  const texts = context2?.map((row) => row.text) ?? []
  expect(texts).toContain("我回来后的问题")
  expect(texts).not.toContain("Bob 离群期间的内部讨论")
  expect(texts).not.toContain("Agent 加入前的秘密")
  await store.cancel(bobRun.id, bob.actorId, { viewerUserId: bob.userId })

  await im.changeMember(id, alice.actorId, carol.actorId, "invite")
  await sendGroup(id, carol, "入群后的触发", { mentionActorIds: [a1.actorId] })
  const carolRuns = (await groupRuns(carol, id)).items
  const carolHistory = await im.history(id, carol.actorId, {}, 50)
  const visibleTriggerIds = new Set(
    (carolHistory?.items ?? []).map(({ id: messageId }) => messageId),
  )
  expect(carolRuns.length).toBe(1)
  expect(
    carolRuns.every((run) => visibleTriggerIds.has(run.triggerMessageId)),
  ).toBe(true)
  expect(carolRuns.map((r) => r.id)).not.toContain(firstRun.id)
  expect(
    (await call("GET", `/api/v1/agent-runs/${firstRun.id}`, carol.cookie))
      .status,
  ).toBe(404)
  expect(
    (
      await call(
        "POST",
        `/api/v1/agent-runs/${firstRun.id}/cancel`,
        carol.cookie,
        {},
      )
    ).status,
  ).toBe(404)
  expect(
    (
      await call(
        "POST",
        `/api/v1/agent-runs/${firstRun.id}/retry`,
        carol.cookie,
        {},
      )
    ).status,
  ).toBe(404)
  expect(
    (await call("GET", `/api/v1/agent-runs/${firstRun.id}/audit`, carol.cookie))
      .status,
  ).toBe(404)
  expect(
    (carolHistory?.items ?? []).some(
      (m) => m.parts[0].text === "Agent 加入前的秘密",
    ),
  ).toBe(false)
})

test("all active members receive ordered deltas and identical finals; revocation blocks late writes and streams", async () => {
  const [alice, bob] = await Promise.all([
    account("M6 Stream A"),
    account("M6 Stream B"),
  ])
  await befriend(alice, bob)
  const a1 = await makeAgent(alice, "StreamBot", true)
  const { id } = await makeGroup(alice, [bob], [a1])

  // Drain unpublished run-event rows from earlier fixtures before asserting per-socket delta frames.
  for (let i = 0; i < 50; i++) {
    const [row] = await sql<
      { pending: number }[]
    >`select count(*)::int as pending from flockai.agent_run_events where published_at is null`
    if (!row?.pending) break
    await flushAll()
  }
  const sa = connect(alice.cookie)
  const sb = connect(bob.cookie)
  try {
    await Promise.all([
      sa.waitFor((f) => f.type === "ready"),
      sb.waitFor((f) => f.type === "ready"),
    ])
    await Promise.all([sa.subscribe(id), sb.subscribe(id)])

    await sendGroup(id, alice, "流式协作请求", {
      mentionActorIds: [a1.actorId],
    })
    await flushAll()
    const [run] = (await groupRuns(bob, id)).items
    if (!run) throw new Error("Missing group run")
    const c = await store.claim(run.id, 5000, agentLimitsSchema.parse({}))
    if (c.status !== "claimed") throw new Error("Expected claim")
    await store.snapshot(c.claim, "群草稿一", usage())
    await flushAll()
    await store.snapshot(c.claim, "群草稿一二", usage())
    await flushAll()

    await Promise.all([
      sa.waitFor(
        (f) =>
          f.type === "event" &&
          f.event.type === "agent.run.delta" &&
          f.event.payload.delta === "二",
      ),
      sb.waitFor(
        (f) =>
          f.type === "event" &&
          f.event.type === "agent.run.delta" &&
          f.event.payload.delta === "二",
      ),
    ])
    expect((await views.get(bob.actorId, run.id))?.output).toBe("群草稿一二")
    expect((await views.get(bob.actorId, run.id))?.triggerActorId).toBe(
      alice.actorId,
    )
    const aLatest = sa.frames.filter(
      (f) =>
        f.type === "event" &&
        (f.event.type === "agent.run.updated" ||
          f.event.type === "agent.run.delta"),
    )
    expect(aLatest.length).toBeGreaterThan(0)

    const runFrames = sb.frames
      .filter((f) => f.type === "event" && f.event.conversationId === id)
      .map((f) => (f.type === "event" ? f.event : null))
      .filter(
        (
          event,
        ): event is Extract<
          import("@flockai/protocol").ImEvent,
          { type: "agent.run.updated" | "agent.run.delta" }
        > =>
          !!event &&
          (event.type === "agent.run.updated" ||
            event.type === "agent.run.delta"),
      )
    const deltas = runFrames.filter((event) => event.type === "agent.run.delta")
    if (deltas.length < 2) {
      console.log(
        "M6 delta trace",
        JSON.stringify(
          sb.frames.filter(
            (f) => f.type === "event" && f.event.conversationId === id,
          ),
        ),
      )
    }
    expect(deltas.length).toBeGreaterThanOrEqual(2)
    const joined = runFrames
      .map((event) =>
        event.type === "agent.run.delta"
          ? event.payload.delta
          : event.payload.output,
      )
      .join("")
    expect(joined.endsWith("群草稿一二")).toBe(true)
    for (let i = 1; i < deltas.length; i++) {
      const prev = deltas[i - 1]
      const curr = deltas[i]
      if (prev?.type === "agent.run.delta" && curr?.type === "agent.run.delta")
        expect(curr.payload.baseRevision).toBe(prev.payload.revision)
    }

    const sc = connect(bob.cookie)
    try {
      await sc.waitFor((f) => f.type === "ready")
      await sc.subscribe(id)
      await store.snapshot(c.claim, "群草稿一二三四", usage())
      await flushAll()
      await sc.waitFor(
        (f) =>
          f.type === "event" &&
          f.event.type === "agent.run.updated" &&
          f.event.payload.output === "群草稿一二三四",
      )
      expect(
        sc.frames.some(
          (f) => f.type === "event" && f.event.type === "agent.run.delta",
        ),
      ).toBe(false)
    } finally {
      sc.socket.close()
    }

    expect(
      (
        await call(
          "DELETE",
          `/api/v1/conversations/${id}/members/${bob.actorId}`,
          alice.cookie,
        )
      ).status,
    ).toBe(200)
    await flushAll()
    await sb.waitFor(
      (f) => f.type === "event" && f.event.type === "member.revoked",
    )
    const beforeCount = sb.frames.length
    expect(
      await store.finish(c.claim, { output: "剩余成员的群最终回复" }),
    ).toBe(true)
    await flushAll()
    await sa.waitFor(
      (f) =>
        f.type === "event" &&
        f.event.type === "message.created" &&
        f.event.payload.parts[0].text === "剩余成员的群最终回复",
    )
    expect(sb.frames.slice(beforeCount)).toHaveLength(0)
    const remainingHistory = await im.history(id, alice.actorId, {}, 30)
    expect(
      remainingHistory?.items.filter(
        (m) => m.parts[0].text === "剩余成员的群最终回复",
      ),
    ).toHaveLength(1)
    const remainingRuns = (await groupRuns(alice, id)).items
    expect(remainingRuns[0]?.state).toBe("completed")
    expect(remainingRuns[0]?.output).toBe("")
    expect(
      (await call("GET", `/api/v1/conversations/${id}/messages`, bob.cookie))
        .status,
    ).toBe(404)
    expect(
      (await call("GET", `/api/v1/conversations/${id}/agent-runs`, bob.cookie))
        .status,
    ).toBe(404)
  } finally {
    sa.socket.close()
    sb.socket.close()
  }
}, 20_000)

function usage() {
  return { inputTokens: 4, outputTokens: 2 }
}

test("cancel and retry in groups enforce trigger/owner roles and resolve cancel-finish races without contradictions", async () => {
  const [owner, trigger, bystander] = await Promise.all([
    account("M6 AgentOwner"),
    account("M6 Trigger"),
    account("M6 Bystander"),
  ])
  await befriend(owner, trigger)
  await befriend(trigger, bystander)
  await befriend(owner, bystander)
  const agent = await makeAgent(owner, "SharedGroupBot")
  const { id } = await makeGroup(owner, [trigger], [agent])
  expect(
    await im.changeMember(id, owner.actorId, bystander.actorId, "invite"),
  ).toBe("ok")

  await sendGroup(id, trigger, "请生成", { mentionActorIds: [agent.actorId] })
  const [run1] = (await groupRuns(bystander, id)).items
  if (!run1) throw new Error("Missing group run")
  const limitsDefault = agentLimitsSchema.parse({})
  const claimed = await store.claim(run1.id, 5000, limitsDefault)
  expect(claimed.status).toBe("claimed")
  if (claimed.status !== "claimed") return

  expect(
    (
      await call(
        "POST",
        `/api/v1/agent-runs/${run1.id}/cancel`,
        bystander.cookie,
        {},
      )
    ).status,
  ).toBe(409)
  expect(
    (
      await call(
        "POST",
        `/api/v1/agent-runs/${run1.id}/cancel`,
        owner.cookie,
        {},
      )
    ).status,
  ).toBe(200)
  expect((await views.get(trigger.actorId, run1.id))?.state).toBe("cancelled")
  expect(
    await store.finish(claimed.claim, { output: "取消后的迟到输出" }),
  ).toBe(false)

  await sendGroup(id, trigger, "第二次请求", {
    mentionActorIds: [agent.actorId],
  })
  const failedRun = (await groupRuns(trigger, id)).items.find(
    (r) => r.state === "queued",
  )
  if (!failedRun) throw new Error("Missing second run")
  const cFail = await store.claim(failedRun.id, 5000, limitsDefault)
  if (cFail.status !== "claimed") throw new Error("Claim failed")
  await store.finish(cFail.claim, { error: "MODEL_FAILED" })
  expect(
    (
      await call(
        "POST",
        `/api/v1/agent-runs/${failedRun.id}/retry`,
        bystander.cookie,
        {},
      )
    ).status,
  ).toBe(409)
  const retryOk = await call(
    "POST",
    `/api/v1/agent-runs/${failedRun.id}/retry`,
    trigger.cookie,
  )
  expect(retryOk.status).toBe(200)
  const attempt2 = await retryOk.json()
  expect(attempt2.attempt).toBe(2)
  expect(attempt2.previousRunId).toBe(failedRun.id)
  expect(attempt2.triggerActorId).toBe(trigger.actorId)
  expect(
    (
      await call(
        "POST",
        `/api/v1/agent-runs/${failedRun.id}/retry`,
        trigger.cookie,
        {},
      )
    ).status,
  ).toBe(409)

  const cRace = await store.claim(attempt2.id, 5000, limitsDefault)
  if (cRace.status !== "claimed") throw new Error("Race claim failed")
  await Promise.all([
    store.cancel(attempt2.id, trigger.actorId, {
      viewerUserId: trigger.userId,
    }),
    store.finish(cRace.claim, { output: "竞态终稿" }),
  ])
  const settledRun = await views.get(trigger.actorId, attempt2.id)
  expect(
    settledRun ? ["cancelled", "completed"].includes(settledRun.state) : false,
  ).toBe(true)
  const allMessages = await im.history(id, trigger.actorId, {}, 50)
  if (settledRun?.state === "cancelled") {
    expect(settledRun.output).toBe("")
    expect(settledRun.resultMessageId).toBeNull()
    expect(allMessages?.items.some((m) => m.parts[0].text === "竞态终稿")).toBe(
      false,
    )
  } else {
    expect(
      allMessages?.items.filter((m) => m.id === settledRun?.resultMessageId),
    ).toHaveLength(1)
  }

  await sendGroup(id, trigger, "第三次请求", {
    mentionActorIds: [agent.actorId],
  })
  const third = (await groupRuns(trigger, id)).items.find(
    (r) => r.state === "queued",
  )
  if (!third) throw new Error("Missing third run")
  const cThird = await store.claim(third.id, 5000, limitsDefault)
  if (cThird.status !== "claimed") throw new Error("Third claim failed")
  await store.snapshot(cThird.claim, "部分未授权快照", usage())
  await im.changeMember(id, owner.actorId, agent.actorId, "remove")
  expect(await store.check(cThird.claim)).toBe(false)
  await store.finish(cThird.claim, { output: "移除 Agent 后的输出" })
  const afterRemoval = (await groupRuns(trigger, id)).items.find(
    (r) => r.id === third.id,
  )
  expect(afterRemoval?.state).toBe("failed")
  expect(afterRemoval?.error).toBe("ACCESS_REVOKED")
  expect(afterRemoval?.output).toBe("")
  expect(
    (await im.history(id, trigger.actorId, {}, 50))?.items.some(
      (m) => m.parts[0].text === "移除 Agent 后的输出",
    ),
  ).toBe(false)
})

test("startTool rejects unconfirmed or unregistered tools even when allowed_tools is tampered", async () => {
  const [owner, trigger] = await Promise.all([
    account("M6 ToolOwner"),
    account("M6 ToolTrigger"),
  ])
  await befriend(owner, trigger)
  const agent = await makeAgent(owner, "StartToolBot")
  const { id } = await makeGroup(owner, [trigger], [agent])
  await sql`insert into flockai.agent_tool_permissions (agent_id, name)
    values (${agent.id}, 'draft_action'), (${agent.id}, 'unlisted_admin_tool')`
  expect(
    (
      await sendGroup(id, trigger, "触发工具", {
        mentionActorIds: [agent.actorId],
      })
    ).status,
  ).toBe(200)
  const [run] = (await groupRuns(trigger, id)).items
  if (!run) throw new Error("Missing run")
  const c = await store.claim(run.id, 5000, agentLimitsSchema.parse({}))
  if (c.status !== "claimed") throw new Error("Manual claim failed")
  await sql`update flockai.agent_runs set allowed_tools = ${JSON.stringify(["draft_action", "unlisted_admin_tool"])}::jsonb where id = ${run.id}`
  expect(
    await store.startTool(c.claim, "draft_action", "side-call"),
  ).toBeUndefined()
  expect(
    await store.startTool(c.claim, "unlisted_admin_tool", "unknown-call"),
  ).toBeUndefined()
  await store.cancel(run.id, trigger.actorId, {
    viewerUserId: trigger.userId,
  })
})

test("worker executes only confirmed side-effect tools, keeps audit isolated, and never replays side effects on unconfirmed retry", async () => {
  const [owner, trigger, other] = await Promise.all([
    account("M6 ToolWorkerOwner"),
    account("M6 ToolWorkerTrigger"),
    account("M6 ToolWorkerOther"),
  ])
  await befriend(owner, trigger)
  await befriend(owner, other)
  const agent = await makeAgent(owner, "ToolWorkerBot", true)
  const { id } = await makeGroup(owner, [trigger], [agent])
  await im.changeMember(id, owner.actorId, other.actorId, "invite")
  await sql`insert into flockai.agent_tool_permissions (agent_id, name)
    values (${agent.id}, 'draft_action'), (${agent.id}, 'unlisted_admin_tool')`

  type StreamResult = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>
  type Part = StreamResult["stream"] extends ReadableStream<infer T> ? T : never
  const stepUsage = {
    inputTokens: { total: 11, noCache: 11, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  }
  const toolOffers: { branch: string; tools: string[] }[] = []
  function promptBranch(prompt: unknown) {
    const serialized = JSON.stringify(prompt)
    if (serialized.includes("第二次触发-失败后重试")) return "fail-branch"
    if (serialized.includes("请执行草稿工具")) return "draft-branch"
    return "cleanup-branch"
  }
  const model = new MockLanguageModelV4({
    doStream: async ({ tools, prompt }) => {
      const branch = promptBranch(prompt)
      toolOffers.push({
        branch,
        tools: (tools ?? []).map((t) => t.name),
      })
      if (branch === "fail-branch") throw new Error("planned model failure")
      const hasToolResult = JSON.stringify(prompt).includes('"role":"tool"')
      const parts: Part[] =
        branch === "draft-branch" && !hasToolResult
          ? [
              {
                type: "tool-call",
                toolCallId: "c-side",
                toolName: "draft_action",
                input: '{"text":"SECRET-SIDE-EFFECT-ARGUMENT"}',
              },
              {
                type: "finish",
                finishReason: { unified: "tool-calls", raw: undefined },
                usage: stepUsage,
              },
            ]
          : [
              { type: "text-start", id: "t" },
              {
                type: "text-delta",
                id: "t",
                delta:
                  branch === "draft-branch"
                    ? "草稿协作最终回复"
                    : "后台恢复回复",
              },
              { type: "text-end", id: "t" },
              {
                type: "finish",
                finishReason: { unified: "stop", raw: undefined },
                usage: stepUsage,
              },
            ]
      return {
        stream: new ReadableStream<Part>({
          start(controller) {
            for (const part of parts) controller.enqueue(part)
            controller.close()
          },
        }),
      }
    },
  })
  const limits4 = agentLimitsSchema.parse({ timeoutMs: 5000, concurrency: 4 })
  const worker = createAgentWorker({
    store,
    redisUrl,
    limits: limits4,
    toolRegistry: registry,
    resolveModel: () => model,
    prefix: `flockai-m6-tools-${crypto.randomUUID()}`,
  })
  try {
    await worker.ready()
    expect(
      (
        await sendGroup(id, trigger, "请执行草稿工具", {
          mentionActorIds: [agent.actorId],
          confirmedTools: ["draft_action"],
        })
      ).status,
    ).toBe(200)
    const deadline = Date.now() + 15_000
    let completed = false
    while (Date.now() < deadline) {
      const { items } = await groupRuns(trigger, id)
      const mine = items.find((r) => r.triggerActorId === trigger.actorId)
      if (mine?.state === "completed") {
        completed = true
        break
      }
      await Bun.sleep(60)
    }
    expect(completed).toBe(true)
    const firstDraftOffers = toolOffers.filter(
      (offer) => offer.branch === "draft-branch",
    )
    expect(firstDraftOffers[0]?.tools).toContain(textStatsName)
    expect(firstDraftOffers[0]?.tools).toContain("draft_action")
    expect(firstDraftOffers[0]?.tools).not.toContain("unlisted_admin_tool")

    const { items } = await groupRuns(other, id)
    const doneRun = items.find(
      (r) => r.state === "completed" && r.triggerActorId === trigger.actorId,
    )
    if (!doneRun) throw new Error("Missing completed run")
    expect(doneRun.tools.map((t) => t.name)).toContain("draft_action")
    expect(doneRun.tools.every((t) => t.label.length > 0)).toBe(true)
    expect(
      (await views.list(other.actorId, id))
        .find((r) => r.id === doneRun.id)
        ?.tools.map((t) => t.label),
    ).toContain("草稿动作")
    expect(doneRun.tools.map((t) => t.state)).toContain("completed")
    expect(JSON.stringify(doneRun)).not.toContain("SECRET-SIDE-EFFECT-ARGUMENT")

    expect(
      (
        await call(
          "GET",
          `/api/v1/agent-runs/${doneRun.id}/audit`,
          other.cookie,
        )
      ).status,
    ).toBe(404)
    const auditAsTrigger = await call(
      "GET",
      `/api/v1/agent-runs/${doneRun.id}/audit`,
      trigger.cookie,
    )
    expect(auditAsTrigger.status).toBe(200)
    const audit = await auditAsTrigger.json()
    expect(audit.model).toEqual({ provider: "mock", model: "local" })
    expect(audit.confirmedTools).toEqual(["draft_action"])
    expect(JSON.stringify(audit)).not.toContain("SECRET-SIDE-EFFECT-ARGUMENT")
    expect(JSON.stringify(audit)).not.toContain("Only answer when explicitly")
    expect(
      (
        await call(
          "GET",
          `/api/v1/agent-runs/${doneRun.id}/audit`,
          owner.cookie,
        )
      ).status,
    ).toBe(200)

    await sendGroup(id, trigger, "第二次触发-失败后重试", {
      mentionActorIds: [agent.actorId],
      confirmedTools: ["draft_action"],
    })
    let failedId = ""
    const failDeadline = Date.now() + 15_000
    while (Date.now() < failDeadline) {
      const { items: current } = await groupRuns(trigger, id)
      const failed = current.find(
        (r) => r.state === "failed" && r.triggerActorId === trigger.actorId,
      )
      if (failed) {
        failedId = failed.id
        break
      }
      await Bun.sleep(60)
    }
    expect(failedId).not.toBe("")
    const firstFailOffers = toolOffers.filter(
      (offer) => offer.branch === "fail-branch",
    )
    expect(firstFailOffers[0]?.tools).toContain("draft_action")

    const beforeRetryOffers = toolOffers.length
    const retryRow = await store.retry(failedId, trigger.actorId, {
      viewerUserId: trigger.userId,
    })
    if (!retryRow) throw new Error("Retry did not create attempt")
    const retryDeadline = Date.now() + 15_000
    while (Date.now() < retryDeadline) {
      const summary = await views.get(trigger.actorId, retryRow.id)
      if (summary?.state === "failed") break
      await Bun.sleep(60)
    }
    expect((await views.get(trigger.actorId, retryRow.id))?.state).toBe(
      "failed",
    )
    const retryOffers = toolOffers
      .slice(beforeRetryOffers)
      .filter((offer) => offer.branch === "fail-branch")
    expect(retryOffers.length).toBeGreaterThan(0)
    expect(retryOffers[0]?.tools).toContain(textStatsName)
    expect(retryOffers[0]?.tools).not.toContain("draft_action")
  } finally {
    await worker.close().catch(() => undefined)
  }
}, 45_000)

test("concurrent duplicate claims on the same group run produce one lease", async () => {
  const owner = await account("M6 DupClaim")
  const agent = await makeAgent(owner, "DupBot")
  const { id } = await makeGroup(owner, [], [agent])
  expect(
    (
      await sendGroup(id, owner, "只跑一次", {
        mentionActorIds: [agent.actorId],
      })
    ).status,
  ).toBe(200)
  const [run] = (await groupRuns(owner, id)).items
  if (!run) throw new Error("Missing run")
  const limitsDefault = agentLimitsSchema.parse({})
  const results = await Promise.all([
    store.claim(run.id, 5000, limitsDefault),
    store.claim(run.id, 5000, limitsDefault),
    store.claim(run.id, 5000, limitsDefault),
  ])
  expect(results.map((r) => r.status).sort()).toEqual([
    "claimed",
    "ignored",
    "ignored",
  ])
  await store.cancel(run.id, owner.actorId, {})
})
