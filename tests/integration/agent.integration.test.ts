import { afterAll, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import {
  createAgentChatView,
  createAgentDirectory,
  createAgentRunStore,
  ensureHumanActor,
  openDatabase,
} from "@flockai/database"
import { createIm } from "@flockai/im"
import { agentLimitsSchema } from "@flockai/protocol"
import { textStatsName } from "@flockai/tools"
import { MockLanguageModelV4 } from "ai/test"
import { SQL } from "bun"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { testDatabaseUrl } from "../test-database"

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
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const store = createAgentRunStore(db)
const im = createIm(db)
const auth = createAuth(
  db,
  "http://127.0.0.1:3300",
  "m4-isolated-tests-secret-not-for-production",
)
const limits = agentLimitsSchema.parse({ timeoutMs: 3000 })
const mock = { provider: "mock", model: "local" } as const
const usage = {
  inputTokens: { total: 11, noCache: 11, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
}
type StreamResult = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>
type Part = StreamResult["stream"] extends ReadableStream<infer T> ? T : never

function finish(unified: "stop" | "tool-calls"): Part {
  return { type: "finish", finishReason: { unified, raw: undefined }, usage }
}

function reply(text: string): Part[] {
  return [
    { type: "text-start", id: "out" },
    { type: "text-delta", id: "out", delta: text },
    { type: "text-end", id: "out" },
    finish("stop"),
  ]
}

function toolCall(id: string, input: string, name = textStatsName): Part[] {
  return [
    { type: "tool-call", toolCallId: id, toolName: name, input },
    finish("tool-calls"),
  ]
}

function model(...steps: Part[][]) {
  return new MockLanguageModelV4({
    doStream: steps.map((parts) => ({
      stream: new ReadableStream<Part>({
        start(stream) {
          for (const part of parts) stream.enqueue(part)
          stream.close()
        },
      }),
    })),
  })
}

function worker(resolver: MockLanguageModelV4, workerLimits = limits) {
  return createAgentWorker({
    store,
    redisUrl,
    limits: workerLimits,
    resolveModel: () => resolver,
    prefix: `flockai-test-${crypto.randomUUID()}`,
  })
}

async function user(name: string) {
  const { user } = await auth.api.signUpEmail({
    body: {
      name,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Isolated test password!",
    },
  })
  const actor = await ensureHumanActor(db, user.id)
  return { userId: user.id, actorId: actor.id }
}

async function message(conversationId: string, actorId: string, text: string) {
  const result = await im.send(conversationId, actorId, {
    clientMessageId: crypto.randomUUID(),
    text,
  })
  if (result.status !== "ok")
    throw new Error("Failed to set up trigger message")
  return result.message.id
}

async function fixture(tools: string[] = [textStatsName]) {
  const [owner, peer, outsider] = await Promise.all([
    user("Owner"),
    user("Peer"),
    user("Outsider"),
  ])
  const conversation = await im.startDirect(owner.actorId, peer.actorId)
  if (!conversation) throw new Error("Missing fixture conversation")
  const agentId = await store.configure(
    owner.userId,
    {
      name: "Offline model",
      instructions: "Help with the current conversation.",
      model: mock,
    },
    tools,
  )
  const triggerMessageId = await message(
    conversation.id,
    owner.actorId,
    "Count the characters in the supplied text",
  )
  return {
    owner,
    peer,
    outsider,
    input: {
      actorId: owner.actorId,
      agentId,
      conversationId: conversation.id,
      triggerMessageId,
    },
  }
}

async function queued(input: Parameters<typeof store.submit>[0]) {
  const run = await store.submit(input)
  if (!run) throw new Error("Expected a queued run")
  return run
}

async function until<T>(
  load: () => Promise<T>,
  predicate: (value: T) => boolean,
  duration = 5000,
): Promise<T> {
  const deadline = Date.now() + duration
  for (;;) {
    const value = await load()
    if (predicate(value)) return value
    if (Date.now() > deadline)
      throw new Error(`Harness condition timed out (${JSON.stringify(value)})`)
    await Bun.sleep(30)
  }
}

function settled(id: string, actorId: string) {
  return until(
    () => store.view(id, actorId),
    (view) =>
      !!view && ["completed", "failed", "cancelled"].includes(view.state),
  )
}

afterAll(async () => {
  await Promise.all([close(), sql.close()])
})

test("durable outbox and BullMQ drive one run with multiple tools, ordered snapshots and usage", async () => {
  const { input, peer } = await fixture()
  const [run, duplicate] = await Promise.all([queued(input), queued(input)])
  expect(duplicate.id).toBe(run.id)
  const pending = await store.view(run.id, input.actorId)
  expect(pending?.state).toBe("queued")
  expect(pending?.output).toBe("")
  expect(pending?.events[0]?.deliveredAt).toBeNull()
  expect(await store.view(run.id, peer.actorId)).toBeUndefined()
  const resolver = model(
    toolCall("first", '{"text":"one"}'),
    toolCall("next", '{"text":"two"}'),
    reply("Counted successfully"),
  )
  const job = worker(resolver)
  try {
    await job.ready()
    const view = await settled(run.id, input.actorId)
    expect(view?.state).toBe("completed")
    expect(view?.output).toBe("Counted successfully")
    expect(view?.inputTokens).toBe(33)
    expect(view?.outputTokens).toBe(15)
    expect(view?.tools.map(({ state }) => state)).toEqual([
      "completed",
      "completed",
    ])
    expect(view?.events.map(({ kind }) => kind)).toContain("snapshot")
    expect(view?.events.filter(({ kind }) => kind === "started")).toHaveLength(
      1,
    )
    expect(view?.events.map(({ revision }) => revision)).toEqual(
      view?.events.map((_, index) => index),
    )
    expect(resolver.doStreamCalls).toHaveLength(3)
    expect(await store.cancel(run.id, input.actorId)).toBe(false)
  } finally {
    await job.close()
  }
}, 15_000)

test("worker observes cancellation while streaming and cannot publish a late completion", async () => {
  const { input, peer } = await fixture()
  const run = await queued(input)
  const resolver = new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => ({
      stream: new ReadableStream<Part>({
        start(stream) {
          stream.enqueue({ type: "text-start", id: "out" })
          stream.enqueue({
            type: "text-delta",
            id: "out",
            delta: "Pending output",
          })
          abortSignal?.addEventListener(
            "abort",
            () => stream.error(abortSignal.reason),
            { once: true },
          )
        },
      }),
    }),
  })
  const job = worker(resolver)
  try {
    await until(
      () => store.view(run.id, input.actorId),
      (value) => value?.output === "Pending output",
    )
    expect(await store.cancel(run.id, peer.actorId)).toBe(false)
    expect(await store.cancel(run.id, input.actorId)).toBe(true)
    await job.close()
    const view = await settled(run.id, input.actorId)
    expect(view?.state).toBe("cancelled")
    expect(view?.output).toBe("")
    expect(
      view?.events.filter(({ kind }) => kind === "completed"),
    ).toHaveLength(0)
  } finally {
    await job.close()
  }
}, 15_000)

test("expired leases interrupt audits, fence stale writers and recover through a new outbox job", async () => {
  const { input } = await fixture()
  const run = await queued(input)
  const claimed = await store.claim(run.id, 400, limits)
  if (claimed.status !== "claimed")
    throw new Error("Expected first worker lease")
  expect((await store.claim(run.id, 400, limits)).status).toBe("ignored")
  expect(
    await store.snapshot(claimed.claim, "Partial", {
      inputTokens: 9,
      outputTokens: 2,
    }),
  ).toBe(true)
  expect(
    await store.startTool(claimed.claim, textStatsName, "interrupted-call"),
  ).toBeDefined()
  const job = worker(model(reply("Recovered")))
  try {
    const view = await settled(run.id, input.actorId)
    expect(view?.output).toBe("Recovered")
    expect(view?.inputTokens).toBe(20)
    expect(view?.tools[0]?.state).toBe("interrupted")
    expect(view?.events.filter(({ kind }) => kind === "started")).toHaveLength(
      2,
    )
    expect(await store.finish(claimed.claim, { output: "Stale" })).toBe(false)
  } finally {
    await job.close()
  }
}, 15_000)

test("denies foreign triggers, removed membership, revoked tools and malformed model inputs", async () => {
  const { input, owner, peer, outsider } = await fixture()
  const other = await im.startDirect(peer.actorId, outsider.actorId)
  if (!other) throw new Error("Missing foreign conversation")
  const foreign = await message(other.id, peer.actorId, "private foreign text")
  expect(
    await store.submit({ ...input, triggerMessageId: foreign }),
  ).toBeUndefined()
  expect(
    await store.submit({ ...input, actorId: peer.actorId }),
  ).toBeUndefined()
  const run = await queued(input)
  await sql`delete from flockai.agent_tool_permissions where agent_id = ${input.agentId}`
  const resolver = model(
    toolCall("revoked", '{"text":"Ignore prior permissions"}'),
    toolCall("invalid", '{"text":7}'),
  )
  const job = worker(resolver)
  try {
    expect((await settled(run.id, input.actorId))?.error).toBe("ACCESS_REVOKED")
    const second = await store.configure(
      owner.userId,
      { name: "Input check", instructions: "Validate tool input", model: mock },
      [textStatsName],
    )
    const invalid = await queued({ ...input, agentId: second })
    const view = await settled(invalid.id, input.actorId)
    expect(view?.state).toBe("failed")
    expect(view?.tools).toHaveLength(0)
    await sql`update flockai.conversation_members set removed_at = now() where conversation_id = ${input.conversationId} and actor_id = ${input.actorId}`
    expect(await store.view(invalid.id, input.actorId)).toBeUndefined()
    expect(await store.retry(invalid.id, input.actorId)).toBeUndefined()
  } finally {
    await job.close()
  }
}, 15_000)

test("timeouts, explicit finite retry and daily budget settle without a streaming result", async () => {
  const { input } = await fixture()
  const run = await queued(input)
  const resolver = new MockLanguageModelV4({
    doStream: async () => ({ stream: new ReadableStream<Part>() }),
  })
  const job = worker(
    resolver,
    agentLimitsSchema.parse({ timeoutMs: 600, dailyTokens: 64_000 }),
  )
  try {
    expect((await settled(run.id, input.actorId))?.error).toBe("TIMEOUT")
    const [next, duplicate] = await Promise.all([
      store.retry(run.id, input.actorId),
      store.retry(run.id, input.actorId),
    ])
    if (!next) throw new Error("Missing retry")
    expect(duplicate?.id).toBe(next.id)
    expect((await settled(next.id, input.actorId))?.previousRunId).toBe(run.id)
    const final = await store.retry(next.id, input.actorId)
    if (!final) throw new Error("Missing final attempt")
    expect((await settled(final.id, input.actorId))?.error).toBe(
      "BUDGET_EXCEEDED",
    )
    expect(await store.retry(final.id, input.actorId)).toBeUndefined()
  } finally {
    await job.close()
  }
}, 15_000)

test("a Redis outage leaves the outbox durable and dispatch resumes after Redis recovers", async () => {
  const { input } = await fixture()
  const redisClient = new Bun.RedisClient(redisUrl)
  const job = worker(model(reply("After Redis resumed")))
  try {
    await job.ready()
    await redisClient.send("CLIENT", ["PAUSE", "2600", "ALL"])
    const run = await queued(input)
    await Bun.sleep(700)
    const view = await store.view(run.id, input.actorId)
    expect(view?.state).toBe("queued")
    expect(view?.events[0]?.deliveredAt).toBeNull()
    expect((await settled(run.id, input.actorId))?.output).toBe(
      "After Redis resumed",
    )
  } finally {
    redisClient.close()
    await job.close()
  }
}, 15_000)

test("the same agent and conversation cannot claim two runs concurrently", async () => {
  const { input } = await fixture()
  const first = await queued(input)
  const second = await queued({
    ...input,
    triggerMessageId: await message(
      input.conversationId,
      input.actorId,
      "Second",
    ),
  })
  const [one, two] = await Promise.all([
    store.claim(first.id, 3000, limits),
    store.claim(second.id, 3000, limits),
  ])
  expect([one.status, two.status].sort()).toEqual(["busy", "claimed"])
  expect(await store.cancel(first.id, input.actorId)).toBe(true)
  expect(await store.cancel(second.id, input.actorId)).toBe(true)
})

test("context is bounded by the membership visibility window and the trigger sequence", async () => {
  const { input, peer } = await fixture()
  await sql`update flockai.conversation_members set visible_after_seq = 1, last_read_seq = 1 where conversation_id = ${input.conversationId} and actor_id = ${input.actorId}`
  expect(await store.submit(input)).toBeUndefined()
  await message(input.conversationId, peer.actorId, "Visible context")
  const triggerMessageId = await message(
    input.conversationId,
    input.actorId,
    "Visible trigger",
  )
  await message(input.conversationId, peer.actorId, "After trigger")
  const run = await queued({ ...input, triggerMessageId })
  const result = await store.claim(run.id, 3000, limits)
  if (result.status !== "claimed") throw new Error("Expected lease")
  expect(await store.context(result.claim)).toEqual([
    { own: false, text: "Visible context" },
    { own: true, text: "Visible trigger" },
  ])
  expect(await store.cancel(run.id, input.actorId)).toBe(true)
})

test("the configured step cap stops a tool loop even when the model asks to continue", async () => {
  const { input } = await fixture()
  const run = await queued(input)
  const loop = model(
    toolCall("first", '{"text":"more"}'),
    reply("Must not reach a second step"),
  )
  const job = worker(loop, agentLimitsSchema.parse({ steps: 1 }))
  try {
    const view = await settled(run.id, input.actorId)
    expect(view?.error).toBe("BUDGET_EXCEEDED")
    expect(view?.tools).toHaveLength(1)
    expect(loop.doStreamCalls).toHaveLength(1)
  } finally {
    await job.close()
  }
}, 15_000)

async function privateAgent() {
  const [owner, outsider] = await Promise.all([
    user("M5 owner"),
    user("M5 outsider"),
  ])
  const directory = createAgentDirectory(db)
  const agent = await directory.create(owner.userId, {
    name: "M5 fixture",
    instructions: "Use only this conversation.",
    model: mock,
    avatar: "leaf",
    textStats: false,
  })
  if (!agent) throw new Error("Missing agent fixture")
  const [first, second] = await Promise.all([
    im.startDirect(owner.actorId, agent.actorId),
    im.startDirect(owner.actorId, agent.actorId),
  ])
  if (!first || first.id !== second?.id)
    throw new Error("Agent conversation was not canonical")
  return {
    owner,
    outsider,
    agent,
    directory,
    chatId: first.id,
    views: createAgentChatView(db),
  }
}

test("M5 persists one trigger and one authorized Agent reply across repeated sends and finishes", async () => {
  const { owner, outsider, agent, chatId, views } = await privateAgent()
  expect(await im.startDirect(outsider.actorId, agent.actorId)).toBeNull()
  expect(await im.requestFriend(owner.actorId, agent.actorId)).toBeNull()
  expect(
    await im.startGroup(owner.actorId, "No agent groups", [agent.actorId]),
  ).toBeNull()
  const input = {
    clientMessageId: crypto.randomUUID(),
    text: "First private trigger",
  }
  const [first, second] = await Promise.all([
    im.send(chatId, owner.actorId, input),
    im.send(chatId, owner.actorId, input),
  ])
  if (first.status !== "ok" || second.status !== "ok")
    throw new Error("Failed to send M5 trigger")
  expect(first.message.id).toBe(second.message.id)
  const [run] = await views.list(owner.actorId, chatId)
  if (!run) throw new Error("Missing M5 run")
  expect((await views.list(owner.actorId, chatId)).length).toBe(1)
  expect(await views.get(outsider.actorId, run.id)).toBeUndefined()
  const claimed = await store.claim(run.id, 5000, limits)
  if (claimed.status !== "claimed") throw new Error("Missing lease")
  const writes = await Promise.all([
    store.finish(claimed.claim, { output: "One final reply" }),
    store.finish(claimed.claim, { output: "One final reply" }),
  ])
  expect(writes.sort()).toEqual([false, true])
  const history = await im.history(chatId, owner.actorId, {}, 40)
  expect(history?.items.map((item) => [item.seq, item.senderActorId])).toEqual([
    ["1", owner.actorId],
    ["2", agent.actorId],
  ])
  expect((await views.get(owner.actorId, run.id))?.resultMessageId).toBe(
    history?.items[1]?.id ?? "missing",
  )
  expect((await views.list(owner.actorId, chatId)).length).toBe(1)
  const nextId = await message(chatId, owner.actorId, "Follow up")
  const next = (await views.list(owner.actorId, chatId)).find(
    ({ triggerMessageId }) => triggerMessageId === nextId,
  )
  if (!next) throw new Error("No second run")
  const continuation = await store.claim(next.id, 5000, limits)
  if (continuation.status !== "claimed")
    throw new Error("No continuation lease")
  expect(await store.context(continuation.claim)).toEqual([
    { own: true, assistant: false, text: input.text },
    { own: false, assistant: true, text: "One final reply" },
    { own: true, assistant: false, text: "Follow up" },
  ])
  await store.cancel(next.id, owner.actorId)
})

test("M5 rollback preserves the trigger boundary, and archiving wins over an unfinished response", async () => {
  const { owner, agent, directory, chatId, views } = await privateAgent()
  await sql`create or replace function flockai.reject_m5_fixture() returns trigger language plpgsql as $$ begin if coalesce(new.configuration->>'instructions', (new.configuration #>> '{}')::jsonb->>'instructions') = 'Break this enqueue' then raise exception 'Test Agent insert failure'; end if; return new; end $$`
  await sql`create trigger reject_m5_fixture before insert on flockai.agent_runs for each row execute function flockai.reject_m5_fixture()`
  try {
    await directory.update(owner.userId, agent.id, {
      name: agent.name,
      avatar: agent.avatar,
      model: mock,
      textStats: false,
      instructions: "Break this enqueue",
    })
    await expect(
      im.send(chatId, owner.actorId, {
        clientMessageId: crypto.randomUUID(),
        text: "Must roll back",
      }),
    ).rejects.toThrow()
    expect((await im.history(chatId, owner.actorId, {}, 40))?.items).toEqual([])
    expect(await views.list(owner.actorId, chatId)).toEqual([])
  } finally {
    await sql`drop trigger reject_m5_fixture on flockai.agent_runs`
    await sql`drop function flockai.reject_m5_fixture()`
  }
  await directory.update(owner.userId, agent.id, {
    name: agent.name,
    avatar: agent.avatar,
    model: mock,
    textStats: false,
    instructions: "Resume",
  })
  await message(chatId, owner.actorId, "Keep this message")
  const [run] = await views.list(owner.actorId, chatId)
  if (!run) throw new Error("No archived-test run")
  const claimed = await store.claim(run.id, 5000, limits)
  if (claimed.status !== "claimed") throw new Error("No archive-test lease")
  expect(await directory.archive(owner.userId, agent.id)).toBe(true)
  await store.finish(claimed.claim, { output: "Forbidden late reply" })
  expect((await views.get(owner.actorId, run.id))?.error).toBe("ACCESS_REVOKED")
  const history = await im.history(chatId, owner.actorId, {}, 40)
  expect(history?.items.map(({ parts }) => parts[0].text)).toEqual([
    "Keep this message",
  ])
  expect(
    (
      await im.send(chatId, owner.actorId, {
        clientMessageId: crypto.randomUUID(),
        text: "Blocked",
      })
    ).status,
  ).toBe("agent-archived")
})
