import { createAgentRunStore, openDatabase } from "@flockai/database"
import { agentLimitsSchema } from "@flockai/protocol"
import { expect, type Page, test } from "@playwright/test"
import { createWorkerModelResolver } from "../../apps/worker/src/resolve-model"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { testDatabaseUrl } from "../test-database"

const masterSecret = "m7-6-e2e-master-secret-0123456789abcdef"
const goodKey = "sk-e2e-ui-key-ABCDEF998877"
const badKey = "sk-e2e-wrong-key-000000"

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page
    .getByLabel("密码", { exact: true })
    .fill("Isolated BYOK password 123!")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
}

function sseLine(value: unknown) {
  return `data: ${JSON.stringify(value)}\n\n`
}

test("BYOK model connections work end-to-end from settings UI to Bot streaming reply via chat-compatible protocol", async ({
  page,
}) => {
  test.setTimeout(90_000)
  page.setDefaultTimeout(12_000)

  const stubCalls: {
    method: string
    path: string
    authorization: string | null
  }[] = []
  const stub = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url)
      stubCalls.push({
        method: req.method,
        path: url.pathname,
        authorization: req.headers.get("authorization"),
      })
      if (req.headers.get("authorization") !== `Bearer ${goodKey}`)
        return Response.json(
          { error: { message: "Invalid API key" } },
          { status: 401 },
        )
      if (req.method === "GET" && url.pathname.endsWith("/models"))
        return Response.json({ data: [{ id: "ui-stub-model" }] })
      if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
        const body = (await req.json()) as { model?: string }
        const model = body.model ?? "ui-stub-model"
        const base = {
          id: "chat_e2e",
          object: "chat.completion.chunk",
          created: 1700000000,
          model,
        }
        const chunks = [
          sseLine({
            ...base,
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content: "界面模型连接" },
                finish_reason: null,
              },
            ],
          }),
          sseLine({
            ...base,
            choices: [
              { index: 0, delta: { content: "回复成功" }, finish_reason: null },
            ],
          }),
          sseLine({
            ...base,
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            usage: { prompt_tokens: 5, completion_tokens: 6, total_tokens: 11 },
          }),
          "data: [DONE]\n\n",
        ]
        return new Response(chunks.join(""), {
          headers: { "Content-Type": "text/event-stream" },
        })
      }
      return Response.json({ error: { message: "Not found" } }, { status: 404 })
    },
  })
  const stubUrl = `http://127.0.0.1:${stub.port}/v1`

  const database = openDatabase(testDatabaseUrl())
  const worker = createAgentWorker({
    store: createAgentRunStore(database.db),
    redisUrl: process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56381",
    limits: agentLimitsSchema.parse({ timeoutMs: 20_000 }),
    resolveModel: createWorkerModelResolver({
      db: database.db,
      masterSecret,
      allowPrivateBaseUrl: true,
      env: { AGENT_MODELS: "[]" },
    }),
    prefix: `flockai-byok-e2e-${crypto.randomUUID()}`,
  })

  try {
    await Promise.all([register(page, "BYOK Tester"), worker.ready()])

    // Deep link directly opens the real 模型与密钥 settings tab via Next rewrite.
    await page.goto("/settings?tab=models")
    const tabBtn = page.getByRole("button", { name: "模型与密钥", exact: true })
    await expect(tabBtn).toHaveAttribute("aria-pressed", "true")
    await page.getByRole("button", { name: "添加模型连接" }).click()

    await expect(page.locator("code").first()).toContainText("/responses")
    await page.getByLabel("接口协议").selectOption("openai-chat")
    await expect(page.locator("code").first()).toContainText(
      "/chat/completions",
    )
    await page.getByLabel("供应商类型").selectOption("openai-compatible")
    await expect(page.getByLabel("接口地址")).toHaveValue("")
    await page.getByLabel("连接名称").fill("界面专用模型")
    await page.getByLabel("接口地址").fill(stubUrl)
    await page.getByLabel("接口密钥").fill(goodKey)
    await page.getByLabel("默认模型名称").fill("ui-stub-model")
    await page.getByRole("button", { name: "测试并保存" }).click()

    await expect(page.getByRole("status")).toContainText("已保存模型连接")
    await expect(page.getByText("••••8877")).toBeVisible()
    expect(await page.locator("body").innerText()).not.toContain(goodKey)

    // Wrong key shows mapped Chinese alert and is never saved.
    await page.getByRole("button", { name: "添加模型连接" }).click()
    await page.getByLabel("供应商类型").selectOption("openai-compatible")
    await page.getByLabel("连接名称").fill("错误密钥连接")
    await page.getByLabel("接口地址").fill(stubUrl)
    await page.getByLabel("接口密钥").fill(badKey)
    await page.getByLabel("默认模型名称").fill("ui-stub-model")
    await page.getByRole("button", { name: "测试并保存" }).click()
    await expect(
      page.getByText("接口密钥无效或没有访问权限，请核对密钥。", {
        exact: true,
      }),
    ).toBeVisible()
    await page.getByRole("button", { name: "取消", exact: true }).click()
    await expect(page.getByText("错误密钥连接")).toHaveCount(0)

    // Create Bot using the connection entry from 我的模型连接 group.
    await page.goto("/workspace")
    await expect(page.getByText("实时连接正常").first()).toBeVisible()
    await page.getByRole("button", { name: "新建会话" }).click()
    const dialog = page.getByRole("dialog", { name: "新建会话" })
    await dialog.getByText("智能体私聊", { exact: true }).click()
    await dialog.getByRole("button", { name: "新建智能体" }).click()
    await dialog.getByLabel("智能体名称").fill("界面兼容助手")
    await dialog.getByLabel("人设").fill("直接给出简短回答")
    await dialog
      .getByLabel("模型")
      .selectOption({ label: "界面专用模型 · ui-stub-model" })
    const selectedValue = await dialog.getByLabel("模型").inputValue()
    expect(selectedValue.startsWith("conn:")).toBe(true)
    await dialog.getByRole("button", { name: "保存智能体" }).click()

    await dialog.getByRole("button", { name: "与 界面兼容助手 私聊" }).click()
    await expect(
      page.getByRole("heading", { name: "界面兼容助手" }),
    ).toBeVisible()

    stubCalls.length = 0
    await page
      .getByRole("textbox", { name: "消息", exact: true })
      .fill("请通过用户模型连接回复")
    await page.getByRole("button", { name: "发送", exact: true }).click()
    await expect(
      page
        .getByRole("list", { name: "消息时间轴" })
        .getByText("界面模型连接回复成功", { exact: true }),
    ).toBeVisible()

    const postCall = stubCalls.find(
      (entry) =>
        entry.method === "POST" && entry.path === "/v1/chat/completions",
    )
    expect(postCall).toBeTruthy()
    expect(postCall?.authorization).toBe(`Bearer ${goodKey}`)

    // Delete protection surfaces mapped Chinese conflict error while a bot references it.
    await page.goto("/settings?tab=models")
    await page.getByRole("button", { name: "删除", exact: true }).click()
    await page.getByRole("button", { name: "确认删除", exact: true }).click()
    await expect(page.getByText(/仍有正在使用的智能体绑定此连接/)).toBeVisible()
  } finally {
    await worker.close().catch(() => undefined)
    stub.stop(true)
    await database.close()
  }
})
