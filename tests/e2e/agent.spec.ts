import { createAgentRunStore, openDatabase } from "@flockai/database"
import {
  agentLimitsSchema,
  agentRecordSchema,
  agentRunListSchema,
  conversationDetailSchema,
  historyPageSchema,
} from "@flockai/protocol"
import { expect, type Page, test } from "@playwright/test"
import { MockLanguageModelV4 } from "ai/test"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
type StreamResult = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>
type Part = StreamResult["stream"] extends ReadableStream<infer T> ? T : never
const finish: Part = {
  type: "finish",
  finishReason: { unified: "stop", raw: undefined },
  usage: {
    inputTokens: { total: 11, noCache: 11, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 5, text: 5, reasoning: 0 },
  },
}

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page
    .getByLabel("密码", { exact: true })
    .fill("Isolated Agent test password!")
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

test("Agent private chat streams, restores, retries, cancels and archives with owner-only access", async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000)
  page.setDefaultTimeout(8_000)
  const other = await browser.newContext({ baseURL: origin })
  const stranger = await other.newPage()
  const { db, close } = openDatabase(testDatabaseUrl())
  let activeStream: ReadableStreamDefaultController<Part> | undefined
  let sequence = 0
  const model = new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => {
      const step = ++sequence
      if (step === 2) throw new Error("mock failure")
      return {
        stream: new ReadableStream<Part>({
          start(stream) {
            activeStream = stream
            if (step === 3) {
              stream.enqueue({
                type: "tool-call",
                toolCallId: "m5-preview",
                toolName: "text_stats",
                input: '{"text":"private tool input marker"}',
              })
              stream.enqueue({
                ...finish,
                finishReason: { unified: "tool-calls", raw: undefined },
              })
              stream.close()
              return
            }
            stream.enqueue({ type: "text-start", id: "output" })
            stream.enqueue({
              type: "text-delta",
              id: "output",
              delta:
                step === 1
                  ? "草稿开始"
                  : step === 4
                    ? "重试成功"
                    : "待取消的草稿",
            })
            if (step === 4) {
              stream.enqueue({ type: "text-end", id: "output" })
              stream.enqueue(finish)
              stream.close()
            } else
              abortSignal?.addEventListener(
                "abort",
                () => stream.error(abortSignal.reason),
                { once: true },
              )
          },
          cancel() {
            activeStream = undefined
          },
        }),
      }
    },
  })
  const worker = createAgentWorker({
    store: createAgentRunStore(db),
    redisUrl: queueUrl(),
    limits: agentLimitsSchema.parse({ timeoutMs: 20_000 }),
    resolveModel: () => model,
    prefix: `flockai-m5-browser-${crypto.randomUUID()}`,
  })
  let block = false
  let disconnect: (() => void) | undefined
  const frames: string[] = []
  await page.routeWebSocket("**/api/v1/ws", (route) => {
    if (block) return route.close({ code: 1012 })
    const upstream = route.connectToServer()
    upstream.onMessage((message) => {
      frames.push(String(message))
      route.send(message)
    })
    disconnect = () => route.close({ code: 1012 })
  })
  const authHeaders = { Origin: origin }
  try {
    await Promise.all([
      register(page, "Agent Owner"),
      register(stranger, "Other User"),
      worker.ready(),
    ])
    await expect(page.getByText("实时连接正常")).toBeVisible()
    await page.getByRole("button", { name: "新建会话" }).click()
    const dialog = page.getByRole("dialog", { name: "新建会话" })
    await dialog.getByText("智能体私聊", { exact: true }).click()
    await dialog.getByRole("button", { name: "新建智能体" }).click()
    await dialog.getByLabel("智能体名称").fill("测试助手")
    await dialog.getByLabel("人设").fill("Use only the current conversation")
    await dialog.getByLabel("模型").selectOption("0")
    await dialog.getByLabel("头像").selectOption("spark")
    await dialog.getByLabel("允许使用只读文本统计").check()
    await dialog.getByRole("button", { name: "保存智能体" }).click()
    await dialog.getByRole("button", { name: "编辑 测试助手" }).click()
    await expect(dialog.getByLabel("允许使用只读文本统计")).toBeChecked()
    await dialog.getByLabel("人设").fill("Only the authorized chat")
    await dialog.getByRole("button", { name: "保存智能体" }).click()
    const config = await page.request.get("/api/v1/agents")
    const { items } = await config.json()
    const targetItem = items.find(
      (item: { name: string }) => item.name === "测试助手",
    )
    if (!targetItem) throw new Error("Created bot missing in directory")
    const agent = agentRecordSchema.parse(targetItem)
    await expect(
      dialog.getByRole("button", { name: "与 测试助手 私聊" }),
    ).toBeVisible()
    const opening = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/conversations") &&
        response.request().method() === "POST",
    )
    await dialog.getByRole("button", { name: "与 测试助手 私聊" }).click()
    const opened = await opening
    expect(opened.ok()).toBe(true)
    const { id } = await opened.json()
    const conversation = `/api/v1/conversations/${id}`
    const detail = conversationDetailSchema.parse(
      await (await page.request.get(conversation)).json(),
    )
    expect(detail.conversation.type).toBe("direct")
    await expect(page.getByRole("heading", { name: "测试助手" })).toBeVisible()
    await send(page, "第一条请求")
    await expect(page.getByText("草稿开始", { exact: true })).toBeVisible()
    expect(activeStream).toBeDefined()
    await new Promise((resolve) => setTimeout(resolve, 350))
    activeStream?.enqueue({ type: "text-delta", id: "output", delta: "并继续" })
    await expect(
      page.getByText("草稿开始并继续", { exact: true }),
    ).toBeVisible()
    await expect
      .poll(() => frames.some((item) => item.includes('"agent.run.delta"')))
      .toBe(true)
    const live = agentRunListSchema.parse(
      await (await page.request.get(`${conversation}/agent-runs`)).json(),
    ).items[0]
    if (!live) throw new Error("Missing live run")
    const runPath = `/api/v1/agent-runs/${live.id}`
    expect(
      (await stranger.request.get(`/api/v1/agents/${agent.id}`)).status(),
    ).toBe(404)
    expect(
      (
        await stranger.request.post("/api/v1/conversations", {
          headers: authHeaders,
          data: { peerActorId: agent.actorId },
        })
      ).status(),
    ).toBe(404)
    expect(
      (await stranger.request.get(`${conversation}/messages`)).status(),
    ).toBe(404)
    expect((await stranger.request.get(runPath)).status()).toBe(404)
    expect(
      (
        await stranger.request.post(`${runPath}/cancel`, {
          headers: authHeaders,
        })
      ).status(),
    ).toBe(404)
    expect(
      (
        await stranger.request.post(`${runPath}/retry`, {
          headers: authHeaders,
        })
      ).status(),
    ).toBe(404)
    const denied = await stranger.evaluate(
      (conversationId) =>
        new Promise<string>((resolve, reject) => {
          const socket = new WebSocket("ws://127.0.0.1:3301/api/v1/ws")
          const timer = setTimeout(() => {
            socket.close()
            reject(new Error("No WS denial"))
          }, 3000)
          socket.onmessage = ({ data }) => {
            const frame = JSON.parse(data)
            if (frame.type === "ready")
              socket.send(
                JSON.stringify({
                  type: "subscribe",
                  conversationId,
                  requestId: crypto.randomUUID(),
                }),
              )
            if (frame.type === "error" || frame.type === "subscribed") {
              clearTimeout(timer)
              resolve(frame.code ?? frame.type)
              socket.close()
            }
          }
        }),
      id,
    )
    expect(denied).toBe("CONVERSATION_NOT_FOUND")
    block = true
    disconnect?.()
    await page.reload()
    await expect(page.getByRole("heading", { name: "测试助手" })).toBeVisible()
    await expect(
      page.getByText("草稿开始并继续", { exact: true }),
    ).toBeVisible()
    activeStream?.enqueue({ type: "text-end", id: "output" })
    activeStream?.enqueue(finish)
    activeStream?.close()
    block = false
    await expect(
      page.locator("li[data-seq]").filter({ hasText: "草稿开始并继续" }),
    ).toHaveCount(1)
    await send(page, "触发失败")
    await expect(page.getByText("生成失败", { exact: true })).toBeVisible()
    await page.getByRole("button", { name: "重试生成" }).click()
    await expect(
      page.locator("li[data-seq]").filter({ hasText: "重试成功" }),
    ).toHaveCount(1)
    await expect(
      page.getByRole("list", { name: "工具执行摘要" }),
    ).toContainText("文本统计 · 完成")
    expect(
      frames.some((frame) => frame.includes("private tool input marker")),
    ).toBe(false)
    await send(page, "触发取消")
    await expect(page.getByText("待取消的草稿", { exact: true })).toBeVisible()
    await page.getByRole("button", { name: "取消生成" }).click()
    await expect(page.getByText("已取消", { exact: true })).toBeVisible()
    await expect(page.getByText("待取消的草稿", { exact: true })).toHaveCount(0)
    const history = historyPageSchema.parse(
      await (await page.request.get(`${conversation}/messages`)).json(),
    )
    expect(
      history.items.filter(
        ({ senderActorId }) => senderActorId === agent.actorId,
      ),
    ).toHaveLength(2)
    await page.getByRole("button", { name: "新建会话" }).click()
    await dialog.getByText("智能体私聊", { exact: true }).click()
    await dialog.getByRole("button", { name: "归档 测试助手" }).click()
    await dialog.getByRole("button", { name: "确认归档" }).click()
    await expect(dialog.getByText("已归档", { exact: true })).toBeVisible()
    await dialog.getByRole("button", { name: "关闭", exact: true }).click()
    await expect(
      page.getByRole("button", { name: "发送", exact: true }),
    ).toBeDisabled()
    await expect(
      page.locator("li[data-seq]").filter({ hasText: "重试成功" }),
    ).toHaveCount(1)
  } finally {
    await worker.close()
    await Promise.all([other.close(), close()])
  }
})
