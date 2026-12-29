import { createAgentRunStore, openDatabase } from "@flockai/database"
import { agentLimitsSchema } from "@flockai/protocol"
import { expect, type Page, test } from "@playwright/test"
import { createWorkerModelResolver } from "../../apps/worker/src/resolve-model"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { testDatabaseUrl } from "../test-database"
import { SQL } from "bun"

const masterSecret = "m7-6-e2e-master-secret-0123456789abcdef"
const goodKey = "sk-ms607-e2e-key-ZZ998877"

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page.getByLabel("密码", { exact: true }).fill("MS607 E2E password 123!")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
  await expect(page.getByText("实时连接正常").first()).toBeVisible()
}

test("MS6-07 bilingual switching keeps terminology consistent in English and restores clean Chinese", async ({
  page,
}) => {
  test.setTimeout(60_000)
  page.setDefaultTimeout(12_000)
  const pageErrors: string[] = []
  page.on("pageerror", (e) => pageErrors.push(String(e)))

  await register(page, "双语术语甲")
  const nav = page.getByRole("navigation", { name: "工作区入口" })
  await expect(
    nav.getByRole("button", { name: "会话", exact: true }),
  ).toBeVisible()
  await expect(
    nav.getByRole("button", { name: "智能体", exact: true }),
  ).toBeVisible()

  await page.goto("/settings?tab=language")
  await page.getByRole("radio", { name: "English", exact: true }).check()
  await expect(page.locator("html")).toHaveAttribute("lang", "en")

  const enNav = page.getByRole("navigation", { name: "Workspace sections" })
  await expect(
    enNav.getByRole("button", { name: "Chats", exact: true }),
  ).toBeVisible()
  await expect(
    enNav.getByRole("button", { name: "Bots", exact: true }),
  ).toBeVisible()
  await expect(
    enNav.getByRole("button", { name: "智能体", exact: true }),
  ).toHaveCount(0)

  // Open Bot hub in English: Bot terminology used consistently, Chinese labels gone.
  await enNav.getByRole("button", { name: "Bots", exact: true }).click()
  await expect(page).toHaveURL(/\/workspace$/)
  await expect(page.getByText("My bots", { exact: true }).first()).toBeVisible()
  await expect(
    page.getByText("Built-in templates", { exact: true }),
  ).toBeVisible()
  await expect(page.getByText("我的智能体", { exact: true })).toHaveCount(0)
  await expect(page.getByText("内置模板", { exact: true })).toHaveCount(0)

  // Switch back to Simplified Chinese: no English leftovers in primary labels.
  await page.getByRole("link", { name: "Settings", exact: true }).click()
  await expect(page).toHaveURL(/\/settings/)
  await page.getByRole("button", { name: "Language", exact: true }).click()
  await page.getByRole("radio", { name: "简体中文", exact: true }).check()
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN")
  const backNav = page.getByRole("navigation", { name: "工作区入口" })
  await expect(
    backNav.getByRole("button", { name: "智能体", exact: true }),
  ).toBeVisible()
  await expect(
    backNav.getByRole("button", { name: "会话", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("navigation", { name: "Workspace sections" }),
  ).toHaveCount(0)
  expect(
    await page.evaluate(() => localStorage.getItem("flockai.locale")),
  ).toBe("zh-CN")
  expect(pageErrors).toEqual([])
})

test("MS6-07 full chain: empty-model guide -> settings adds BYOK connection -> Bot model dropdown -> streamed reply", async ({
  page,
}) => {
  test.setTimeout(120_000)
  page.setDefaultTimeout(15_000)

  const stubCalls: {
    method: string
    path: string
    authorization: string | null
  }[] = []
  const sseLine = (v: unknown) => `data: ${JSON.stringify(v)}\n\n`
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
        return Response.json({ error: { message: "bad key" } }, { status: 401 })
      if (req.method === "GET" && url.pathname === "/v1/models")
        return Response.json({ data: [{ id: "ui-stub-model" }] })
      if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
        const base = {
          id: "chat_ms607",
          object: "chat.completion.chunk",
          created: 1700000000,
          model: "ui-stub-model",
        }
        return new Response(
          [
            sseLine({
              ...base,
              choices: [
                {
                  index: 0,
                  delta: { role: "assistant", content: "全链路连接" },
                  finish_reason: null,
                },
              ],
            }),
            sseLine({
              ...base,
              choices: [
                {
                  index: 0,
                  delta: { content: "回复成功" },
                  finish_reason: null,
                },
              ],
            }),
            sseLine({
              ...base,
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
              usage: {
                prompt_tokens: 4,
                completion_tokens: 6,
                total_tokens: 10,
              },
            }),
            "data: [DONE]\n\n",
          ].join(""),
          { headers: { "Content-Type": "text/event-stream" } },
        )
      }
      return Response.json({ error: { message: "not found" } }, { status: 404 })
    },
  })
  const stubUrl = `http://127.0.0.1:${stub.port}/v1`

  const database = openDatabase(testDatabaseUrl())
  const sql = new SQL(testDatabaseUrl())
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
    prefix: `flockai-ms607-e2e-${crypto.randomUUID()}`,
  })

  try {
    await Promise.all([register(page, "闭环全链路甲"), worker.ready()])

    // 1. Simulate empty catalog/connections in directory so empty-model guide renders.
    await page.route("**/api/v1/agents", async (route) => {
      if (route.request().method() !== "GET") return route.continue()
      const response = await route.fetch()
      const body = (await response.json()) as Record<string, unknown>
      await route.fulfill({
        response,
        json: { ...body, models: [], connections: [] },
      })
    })
    await page.goto("/workspace")
    await page.getByRole("button", { name: "智能体", exact: true }).click()
    await expect(
      page.getByRole("button", { name: "新建智能体", exact: true }),
    ).toBeDisabled()
    const guideLink = page
      .getByRole("link", { name: "前往模型与密钥设置" })
      .first()
    await expect(guideLink).toBeVisible()

    // 2. Follow guide into settings and add real model connection through UI.
    await guideLink.click()
    await expect(page).toHaveURL(/\/settings\?tab=models$/)
    await expect(
      page.getByRole("button", { name: "模型与密钥", exact: true }),
    ).toHaveAttribute("aria-pressed", "true")
    await page.unroute("**/api/v1/agents")

    await expect(async () => {
      await page
        .getByRole("button", { name: "添加模型连接" })
        .click({ timeout: 1_000 })
      await expect(page.getByLabel("供应商类型")).toBeVisible({
        timeout: 1_000,
      })
    }).toPass({ timeout: 10_000 })
    await page.getByLabel("供应商类型").selectOption("openai-compatible")
    await page.getByLabel("接口协议").selectOption("openai-chat")
    await page.getByLabel("连接名称").fill("闭环兼容连接")
    await page.getByLabel("接口地址").fill(stubUrl)
    await page.getByLabel("接口密钥").fill(goodKey)
    await page.getByLabel("默认模型名称").fill("ui-stub-model")
    await page.getByRole("button", { name: "测试并保存" }).click()
    await expect(page.getByRole("status")).toContainText("已保存模型连接")
    await expect(page.getByText("••••8877")).toBeVisible()

    // 3. Create Bot from dialog and select the connection from Bot model dropdown.
    await page.goto("/workspace")
    await expect(page.getByText("实时连接正常").first()).toBeVisible()
    await page.getByRole("button", { name: "新建会话" }).click()
    const dialog = page.getByRole("dialog", { name: "新建会话" })
    await dialog.getByText("智能体私聊", { exact: true }).click()
    await dialog.getByRole("button", { name: "新建智能体" }).click()
    await dialog.getByLabel("智能体名称").fill("闭环兼容助手")
    await dialog.getByLabel("人设").fill("直接简短回答")
    await dialog
      .getByLabel("模型")
      .selectOption({ label: "闭环兼容连接 · ui-stub-model" })
    const selectedValue = await dialog.getByLabel("模型").inputValue()
    expect(selectedValue.startsWith("conn:")).toBe(true)
    await dialog.getByRole("button", { name: "保存智能体" }).click()
    await dialog.getByRole("button", { name: "与 闭环兼容助手 私聊" }).click()
    await expect(
      page.getByRole("heading", { name: "闭环兼容助手" }),
    ).toBeVisible()

    // 4. Streamed reply driven by the BYOK connection; run snapshot contains no key plaintext.
    stubCalls.length = 0
    await page
      .getByRole("textbox", { name: "消息", exact: true })
      .fill("请回复闭环验证")
    await page.getByRole("button", { name: "发送", exact: true }).click()
    await expect(
      page
        .getByRole("list", { name: "消息时间轴" })
        .getByText("全链路连接回复成功", { exact: true }),
    ).toBeVisible()

    const postCall = stubCalls.find(
      (c) => c.method === "POST" && c.path === "/v1/chat/completions",
    )
    expect(postCall?.authorization).toBe(`Bearer ${goodKey}`)

    const snapshots = await sql`
      select configuration::text as cfg from flockai.agent_runs r
      where r.trigger_message_id in (select id from flockai.messages where text = '请回复闭环验证')
    `
    expect(snapshots.length).toBeGreaterThanOrEqual(1)
    for (const row of snapshots) {
      expect(row.cfg.includes(goodKey)).toBe(false)
      expect(row.cfg.includes("keyCiphertext")).toBe(false)
    }
  } finally {
    await worker.close().catch(() => undefined)
    stub.stop(true)
    await sql.close().catch(() => undefined)
    await database.close()
  }
})
