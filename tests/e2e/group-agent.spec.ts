import {
  createAgentDirectory,
  createAgentRunStore,
  openDatabase,
} from "@flockai/database"
import { createIm } from "@flockai/im"
import { agentLimitsSchema } from "@flockai/protocol"
import { expect, type Page, test } from "@playwright/test"
import { MockLanguageModelV4 } from "ai/test"
import { SQL } from "bun"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
type StreamResult = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>
type Part = StreamResult["stream"] extends ReadableStream<infer T> ? T : never

const usage = {
  inputTokens: { total: 11, noCache: 11, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
}
const finish: Part = {
  type: "finish",
  finishReason: { unified: "stop", raw: undefined },
  usage,
}

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page
    .getByLabel("密码", { exact: true })
    .fill("Isolated Group Agent password!")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
}

async function send(page: Page, text: string) {
  await page.getByRole("textbox", { name: "消息", exact: true }).fill(text)
  await page.getByRole("button", { name: "发送", exact: true }).click()
}

function queueUrl() {
  const url = URL.parse(process.env.TEST_REDIS_URL ?? "")
  if (
    url?.protocol !== "redis:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password
  )
    throw new Error("TEST_REDIS_URL must target isolated loopback Redis")
  return url.href
}

test("two humans and two Agents collaborate in one group with @mention, shared streams, retry, cancel and revocation", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000)
  page.setDefaultTimeout(10_000)
  const other = await browser.newContext({ baseURL: origin })
  const bob = await other.newPage()
  bob.setDefaultTimeout(10_000)
  const { db, close } = openDatabase(testDatabaseUrl())
  const im = createIm(db)
  const directory = createAgentDirectory(db)

  let alice: { userId: string; actorId: string } | undefined
  let bobAccount: { userId: string; actorId: string } | undefined
  let alphaId = ""
  let betaId = ""
  const suffix = crypto.randomUUID().slice(0, 5)
  const alphaName = `Alpha-${suffix}`
  const betaName = `Beta-${suffix}`
  const groupName = `M6群-${suffix}`
  const bobName = `群Bob-${suffix}`

  const openStreams = new Map<string, ReadableStreamDefaultController<Part>>()
  let betaFailedOnce = false
  function lastUserText(prompt: unknown) {
    if (!Array.isArray(prompt)) return ""
    for (let i = prompt.length - 1; i >= 0; i--) {
      const message: unknown = prompt[i]
      if (
        !message ||
        typeof message !== "object" ||
        !("role" in message) ||
        message.role !== "user" ||
        !("content" in message)
      )
        continue
      const content = message.content
      if (typeof content === "string") return content
      if (Array.isArray(content))
        return content
          .map((part: unknown) =>
            part &&
            typeof part === "object" &&
            "text" in part &&
            typeof part.text === "string"
              ? part.text
              : "",
          )
          .join(" ")
    }
    return ""
  }
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const text = lastUserText(prompt)
      const hasToolResult = JSON.stringify(prompt).includes('"role":"tool"')
      if (text.includes("请统计文本")) {
        if (!hasToolResult)
          return {
            stream: new ReadableStream<Part>({
              start(stream) {
                stream.enqueue({
                  type: "tool-call",
                  toolCallId: `alpha-tool-${crypto.randomUUID().slice(0, 6)}`,
                  toolName: "text_stats",
                  input: '{"text":"group-secret-tool-input-marker"}',
                })
                stream.enqueue({
                  ...finish,
                  finishReason: { unified: "tool-calls", raw: undefined },
                })
                stream.close()
              },
            }),
          }
        return {
          stream: new ReadableStream<Part>({
            start(stream) {
              openStreams.set("alpha", stream)
              stream.enqueue({ type: "text-start", id: "out" })
              stream.enqueue({
                type: "text-delta",
                id: "out",
                delta: "Alpha群流式片段",
              })
            },
          }),
        }
      }
      if (text.includes("Beta任务-重试")) {
        if (!betaFailedOnce) {
          betaFailedOnce = true
          throw new Error("mock Beta failure")
        }
        return {
          stream: new ReadableStream<Part>({
            start(stream) {
              stream.enqueue({ type: "text-start", id: "out" })
              stream.enqueue({
                type: "text-delta",
                id: "out",
                delta: "Beta重试后的回复",
              })
              stream.enqueue({ type: "text-end", id: "out" })
              stream.enqueue(finish)
              stream.close()
            },
          }),
        }
      }
      if (text.includes("Alpha待取消")) {
        return {
          stream: new ReadableStream<Part>({
            start(stream) {
              openStreams.set("cancel", stream)
              stream.enqueue({ type: "text-start", id: "out" })
              stream.enqueue({
                type: "text-delta",
                id: "out",
                delta: "取消前临时片段",
              })
            },
          }),
        }
      }
      return {
        stream: new ReadableStream<Part>({
          start(stream) {
            stream.enqueue({ type: "text-start", id: "out" })
            stream.enqueue({
              type: "text-delta",
              id: "out",
              delta: "兜底回复",
            })
            stream.enqueue({ type: "text-end", id: "out" })
            stream.enqueue(finish)
            stream.close()
          },
        }),
      }
    },
  })
  const worker = createAgentWorker({
    store: createAgentRunStore(db),
    redisUrl: queueUrl(),
    limits: agentLimitsSchema.parse({ timeoutMs: 25_000, concurrency: 4 }),
    resolveModel: () => model,
    prefix: `flockai-m6-browser-${crypto.randomUUID()}`,
  })

  const wsFrames: string[] = []
  await page.routeWebSocket("**/api/v1/ws", (route) => {
    const upstream = route.connectToServer()
    upstream.onMessage((message) => {
      wsFrames.push(String(message))
      route.send(message)
    })
  })

  try {
    await Promise.all([
      register(page, `群Alice-${suffix}`),
      register(bob, bobName),
      worker.ready(),
    ])
    await expect(page.getByText("实时连接正常")).toBeVisible()
    await expect(bob.getByText("实时连接正常")).toBeVisible()

    const meA = (await (await page.request.get("/api/v1/me")).json()) as {
      user: { id: string }
      actor: { id: string }
    }
    const meB = (await (await bob.request.get("/api/v1/me")).json()) as {
      user: { id: string }
      actor: { id: string }
    }
    alice = { userId: meA.user.id, actorId: meA.actor.id }
    bobAccount = { userId: meB.user.id, actorId: meB.actor.id }
    await im.requestFriend(alice.actorId, bobAccount.actorId)
    const friendRow = (await im.friends(alice.actorId, 10)).items[0]
    if (friendRow)
      await im.respondToFriend(friendRow.id, bobAccount.actorId, "accepted")

    const alpha = await directory.create(alice.userId, {
      name: alphaName,
      instructions: "Answer group tasks concisely.",
      model: { provider: "mock", model: "local" },
      avatar: "spark",
      textStats: true,
    })
    const beta = await directory.create(bobAccount.userId, {
      name: betaName,
      instructions: "Help Bob in group tasks.",
      model: { provider: "mock", model: "local" },
      avatar: "leaf",
      textStats: false,
    })
    if (!alpha || !beta) throw new Error("Failed to create fixture Agents")
    alphaId = alpha.id
    betaId = beta.id

    // Alice creates a group with Bob and Alpha via UI, confirming the AI data notice.
    await page.getByRole("button", { name: "新建会话" }).click()
    const dialog = page.getByRole("dialog", { name: "新建会话" })
    await dialog.locator("summary").filter({ hasText: "创建群聊" }).click()
    await dialog.getByLabel("群名称").fill(groupName)
    await dialog.getByRole("checkbox", { name: bobName }).check()
    await dialog.getByRole("checkbox", { name: alphaName }).check()
    const submitGroup = dialog.getByRole("button", {
      name: "创建群聊",
      exact: true,
    })
    await expect(submitGroup).toBeDisabled()
    await dialog
      .getByRole("checkbox", { name: "确认群 Agent 数据告知" })
      .check()
    await expect(submitGroup).toBeEnabled()
    await submitGroup.click()
    await expect(page.getByRole("heading", { name: groupName })).toBeVisible()
    await expect(
      page
        .getByText("Agent 被明确 @ 时，会读取触发消息", { exact: false })
        .first(),
    ).toBeVisible()

    // Bob sees the AI notice and adds his own Beta Agent from group info.
    await bob.getByRole("button", { name: groupName }).click()
    await expect(bob.getByRole("heading", { name: groupName })).toBeVisible()
    await expect(
      bob
        .getByText("Agent 被明确 @ 时，会读取触发消息", { exact: false })
        .first(),
    ).toBeVisible()
    await bob.getByRole("button", { name: "群信息", exact: true }).click()
    await bob.locator("summary").filter({ hasText: "群成员" }).click()
    await expect(
      bob.getByRole("combobox", { name: "选择我的 Agent" }),
    ).toBeVisible()
    await bob
      .getByRole("combobox", { name: "选择我的 Agent" })
      .selectOption({ label: betaName })
    const addAgentButton = bob.getByRole("button", { name: "添加 Agent" })
    await expect(addAgentButton).toBeDisabled()
    await bob.getByRole("checkbox", { name: "确认群 Agent 数据告知" }).check()
    await addAgentButton.click()
    await expect(
      bob.getByRole("listitem").filter({ hasText: `${betaName} · Agent` }),
    ).toBeVisible()
    await bob.getByRole("button", { name: "群信息", exact: true }).click()

    const conversations = await (
      await page.request.get("/api/v1/conversations?scope=all")
    ).json()
    const groupId = conversations.items.find(
      (c: { id: string; type: string; title?: string }) =>
        c.type === "group" && c.title === groupName,
    )?.id as string
    expect(groupId).toBeTruthy()
    const agentRunsUrl = `/api/v1/conversations/${groupId}/agent-runs`
    const initialRuns = await (await page.request.get(agentRunsUrl)).json()
    expect(initialRuns.items).toHaveLength(0)

    // Plain text @Alpha does not trigger without structured mention.
    await send(page, `@${alphaName} 只是文字没有结构化提及`)
    await expect(
      bob.locator("li[data-seq]").filter({ hasText: "只是文字没有结构化提及" }),
    ).toHaveCount(1)
    expect(
      (await (await page.request.get(agentRunsUrl)).json()).items,
    ).toHaveLength(0)

    // Alice mentions Alpha via structured picker and sends.
    await page.getByRole("button", { name: "提及成员" }).click()
    await page.getByRole("button", { name: `提及 ${alphaName}` }).click()
    await page.getByRole("textbox", { name: "消息", exact: true }).click()
    await page.keyboard.type("请统计文本")
    await expect(page.getByText("提及：", { exact: true })).toBeVisible()
    await page.getByRole("button", { name: "发送", exact: true }).click()

    // Both Alice and Bob see Alpha streaming with its name and AI status.
    const aliceStream = page.locator("li[data-run-id]").filter({
      hasText: "Alpha群流式片段",
    })
    const bobStream = bob.locator("li[data-run-id]").filter({
      hasText: "Alpha群流式片段",
    })
    await expect(aliceStream).toBeVisible()
    await expect(bobStream).toBeVisible()
    await expect(
      aliceStream.getByText(alphaName, { exact: true }),
    ).toBeVisible()
    await expect(bobStream.getByText("由你 @触发")).toHaveCount(0)
    await expect(bobStream.getByText("由群成员触发")).toBeVisible()

    // Beta was NOT triggered by mentioning Alpha.
    await expect(
      bob.locator("li[data-run-id]").filter({ hasText: betaName }),
    ).toHaveCount(0)
    const liveRuns = (await (await bob.request.get(agentRunsUrl)).json()).items
    expect(liveRuns).toHaveLength(1)
    const alphaRunId = liveRuns[0].id as string

    // Non-trigger Bob cannot cancel Alice's run (UI hides button and API rejects).
    await expect(
      bobStream.getByRole("button", { name: "取消生成" }),
    ).toHaveCount(0)
    const denyCancel = await bob.request.post(
      `/api/v1/agent-runs/${alphaRunId}/cancel`,
      { headers: { Origin: origin }, data: {} },
    )
    expect(denyCancel.status()).toBe(409)

    // Complete Alpha stream -> both users see exactly one final message with tool summary.
    const controller = openStreams.get("alpha")
    if (!controller) throw new Error("Alpha stream controller missing")
    controller.enqueue({ type: "text-delta", id: "out", delta: "-完成" })
    controller.enqueue({ type: "text-end", id: "out" })
    controller.enqueue(finish)
    controller.close()
    const finalSelector = "li[data-seq]"
    await expect(
      page.locator(finalSelector).filter({ hasText: "Alpha群流式片段-完成" }),
    ).toHaveCount(1, { timeout: 15_000 })
    await expect(
      bob.locator(finalSelector).filter({ hasText: "Alpha群流式片段-完成" }),
    ).toHaveCount(1, { timeout: 15_000 })
    await expect(
      page
        .getByRole("list", { name: "工具执行摘要" })
        .filter({ hasText: "文本统计 · 完成" })
        .first(),
    ).toBeVisible()
    expect(
      wsFrames.some((f) => f.includes("group-secret-tool-input-marker")),
    ).toBe(false)

    // Bob's Beta fails then retry succeeds; Alice sees shared result without retry button while running/failed.
    await bob.getByRole("button", { name: "提及成员" }).click()
    await bob.getByRole("button", { name: `提及 ${betaName}` }).click()
    await send(bob, "Beta任务-重试")
    await expect(
      bob
        .locator("li[data-run-id]")
        .filter({ hasText: "生成失败" })
        .filter({ hasText: betaName }),
    ).toBeVisible()
    const aliceFailedBeta = page
      .locator("li[data-run-id]")
      .filter({ hasText: betaName })
      .filter({ hasText: "生成失败" })
    await expect(aliceFailedBeta).toBeVisible()
    await expect(
      aliceFailedBeta.getByRole("button", { name: "重试生成" }),
    ).toHaveCount(0)
    await bob
      .locator("li[data-run-id]")
      .filter({ hasText: betaName })
      .getByRole("button", { name: "重试生成" })
      .click()
    await expect(
      page.locator(finalSelector).filter({ hasText: "Beta重试后的回复" }),
    ).toHaveCount(1, { timeout: 15_000 })
    await expect(
      bob.locator(finalSelector).filter({ hasText: "Beta重试后的回复" }),
    ).toHaveCount(1, { timeout: 15_000 })

    // Cross-owner mention: Bob mentions Alice's Alpha and cancels his own triggered run.
    await bob.getByRole("button", { name: "提及成员" }).click()
    await bob.getByRole("button", { name: `提及 ${alphaName}` }).click()
    await send(bob, "Alpha待取消")
    await expect(
      page.locator("li[data-run-id]").filter({ hasText: "取消前临时片段" }),
    ).toBeVisible()
    await bob
      .locator("li[data-run-id]")
      .filter({ hasText: "取消前临时片段" })
      .getByRole("button", { name: "取消生成" })
      .click()
    await expect(
      page.locator("li[data-run-id]").filter({ hasText: "已取消" }),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText("取消前临时片段", { exact: true })).toHaveCount(
      0,
    )

    // Human @mention highlights Bob and triggers no new run.
    const runsBeforeHumanMention = (
      await (await bob.request.get(agentRunsUrl)).json()
    ).items.length
    await page.getByRole("button", { name: "提及成员" }).click()
    await page.getByRole("button", { name: `提及 ${bobName}` }).click()
    await send(page, "请真人 Bob 确认")
    await expect(bob.getByText("提到了你", { exact: true })).toBeVisible()
    expect(
      (await (await bob.request.get(agentRunsUrl)).json()).items.length,
    ).toBe(runsBeforeHumanMention)

    // Remove Beta (Bob's Agent) from group by owner Alice; subsequent mentions to Beta are rejected.
    await page.getByRole("button", { name: "群信息", exact: true }).click()
    await page.locator("summary").filter({ hasText: "群成员" }).click()
    await page.getByRole("button", { name: `移除 ${betaName}` }).click()
    await expect(
      page.getByRole("listitem").filter({ hasText: `${betaName} · Agent` }),
    ).toHaveCount(0)
    const mentionRemoved = await page.request.post(
      `/api/v1/conversations/${groupId}/messages`,
      {
        headers: { Origin: origin },
        data: {
          clientMessageId: crypto.randomUUID(),
          text: "提及已移除的 Agent",
          mentionActorIds: [beta.actorId],
        },
      },
    )
    expect(mentionRemoved.status()).toBe(400)
    expect(alphaId).not.toBe(betaId)

    // Remove Bob from group: Bob loses heading, history and further realtime updates.
    await page.getByRole("button", { name: `移除 ${bobName}` }).click()
    await expect(bob.getByRole("heading", { name: groupName })).toHaveCount(0)
    await expect(bob.getByRole("button", { name: groupName })).toHaveCount(0)
    await page.getByRole("button", { name: "群信息", exact: true }).click()
    await send(page, "Bob移除后的消息")
    await expect(
      page.locator("li[data-seq]").filter({ hasText: "Bob移除后的消息" }),
    ).toHaveCount(1)
    await expect(bob.getByText("Bob移除后的消息")).toHaveCount(0)
  } finally {
    const store = createAgentRunStore(db)
    const sql = new SQL(testDatabaseUrl())
    for (const id of [alphaId, betaId].filter(Boolean)) {
      const active = await sql<
        { id: string; actor_id: string }[]
      >`select r.id, r.actor_id from flockai.agent_runs r where r.agent_id = ${id}::uuid and r.state in ('queued','running')`
      for (const row of active) await store.cancel(row.id, row.actor_id)
    }
    await sql.close()
    await worker.close().catch(() => undefined)
    await Promise.all([other.close(), close()])
  }
})
