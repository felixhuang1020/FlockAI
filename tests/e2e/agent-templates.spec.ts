import { createAgentRunStore, openDatabase } from "@flockai/database"
import { agentLimitsSchema } from "@flockai/protocol"
import { expect, type Page, test } from "@playwright/test"
import { createWorkerModelResolver } from "../../apps/worker/src/resolve-model"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const masterSecret = "m7-6-e2e-master-secret-0123456789abcdef"
const apiKey = "sk-template-e2e-key-1234567890"

function sseLine(value: unknown) {
  return `data: ${JSON.stringify(value)}\n\n`
}

async function register(page: Page) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill("模板体验用户")
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page
    .getByLabel("密码", { exact: true })
    .fill("Template E2E password 123!")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
}

function openAgentsNav(page: Page) {
  return page
    .getByRole("navigation", { name: "工作区入口" })
    .getByRole("button", { name: "智能体", exact: true })
}

test("bot templates hub previews, creates idempotently with zero hidden runs, starter chips send and reply, invite to group works and empty model state guides to settings", async ({
  page,
}) => {
  test.setTimeout(90_000)
  page.setDefaultTimeout(12_000)

  const stubCalls: { path: string; authorization: string | null }[] = []
  const stub = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url)
      stubCalls.push({
        path: url.pathname,
        authorization: req.headers.get("authorization"),
      })
      if (req.headers.get("authorization") !== `Bearer ${apiKey}`)
        return Response.json({ error: { message: "bad key" } }, { status: 401 })
      if (url.pathname.endsWith("/models"))
        return Response.json({ data: [{ id: "stub-chat-model" }] })
      if (url.pathname === "/v1/chat/completions") {
        const base = {
          id: "chat_tpl",
          object: "chat.completion.chunk",
          created: 1700000000,
          model: "stub-chat-model",
        }
        const chunks = [
          sseLine({
            ...base,
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content: "模板任务" },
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
            usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 },
          }),
          "data: [DONE]\n\n",
        ]
        return new Response(chunks.join(""), {
          headers: { "Content-Type": "text/event-stream" },
        })
      }
      return Response.json({ error: { message: "nf" } }, { status: 404 })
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
    prefix: `flockai-tpl-e2e-${crypto.randomUUID()}`,
  })

  try {
    await Promise.all([register(page), worker.ready()])
    await expect(page.getByText("实时连接正常").first()).toBeVisible()

    // Create user's model connection via HTTP API for test setup speed.
    const connRes = await page.request.post("/api/v1/model-connections", {
      data: {
        provider: "openai-compatible",
        apiProtocol: "openai-chat",
        label: "模板专用连接",
        baseUrl: stubUrl,
        apiKey,
        defaultModel: "stub-chat-model",
      },
      headers: { Origin: origin },
    })
    expect(connRes.ok()).toBe(true)

    // Also create a group to test 拉入群 entry.
    const groupRes = await page.request.post("/api/v1/conversations", {
      data: { type: "group", title: "模板协作群", peerActorIds: [] },
      headers: { Origin: origin },
    })
    expect(groupRes.ok()).toBe(true)
    const group = (await groupRes.json()) as { id: string }

    await openAgentsNav(page).click()
    await expect(
      page.getByRole("heading", { name: "智能体", exact: true, level: 1 }),
    ).toBeVisible()
    for (const name of [
      "通用助理",
      "文案润色",
      "代码评审",
      "学习讲解",
      "资料速读摘要",
    ]) {
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible()
    }

    // Preview template before creation without creating anything.
    await page.getByRole("button", { name: "预览模板 通用助理" }).click()
    const previewDialog = page.getByRole("dialog")
    await expect(previewDialog.getByText("产出示例预览")).toBeVisible()
    await expect(
      previewDialog.getByText("本周行动建议（按优先级）"),
    ).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)

    // Use template -> choose connection model -> create and enter chat.
    await page.getByRole("button", { name: "使用模板 通用助理" }).click()
    const useDialog = page.getByRole("dialog")
    await useDialog
      .getByLabel("模型")
      .selectOption({ label: "模板专用连接 · stub-chat-model" })
    await useDialog.getByRole("button", { name: "创建并进入私聊" }).click()

    await expect(
      page.getByRole("heading", { name: "通用助理", exact: true }),
    ).toBeVisible()
    const timeline = page.getByRole("list", { name: "消息时间轴" })
    await expect(timeline.getByText(/我是你的通用助理/).first()).toBeVisible()

    await page.getByRole("button", { name: "会话详情", exact: true }).click()
    const info = page.getByRole("complementary", { name: "会话详情面板" })
    await expect(
      info.getByRole("button", { name: "简介", exact: true }),
    ).toBeVisible()
    await expect(info.getByText("欢迎引导", { exact: true })).toBeVisible()
    await info.getByRole("button", { name: "权限与数据" }).click()
    await expect(info.getByText(/字节上下文预算/)).toBeVisible()
    await info.getByRole("button", { name: "会话偏好" }).click()
    const pinned = info.getByRole("checkbox", { name: "置顶" })
    await pinned.click()
    await expect(pinned).toBeChecked()
    await info.getByRole("button", { name: "关闭详情" }).click()

    const chipsGroup = page.getByRole("group", { name: "快捷任务" })
    await expect(chipsGroup).toBeVisible()
    await expect(chipsGroup.getByRole("button")).toHaveCount(4)

    // Verify zero hidden agent runs were created for welcome message.
    const convs = (await (
      await page.request.get("/api/v1/conversations?scope=all&limit=50")
    ).json()) as { items: { id: string; peer?: { name: string } }[] }
    const botConv = convs.items.find((item) => item.peer?.name === "通用助理")
    expect(botConv).toBeTruthy()
    const runsBefore = (await (
      await page.request.get(`/api/v1/conversations/${botConv?.id}/agent-runs`)
    ).json()) as { items: unknown[] }
    expect(runsBefore.items.length).toBe(0)

    // Clicking a starter chip sends it as user's own message and triggers real BYOK reply.
    const firstPrompt = (
      await chipsGroup.getByRole("button").first().innerText()
    ).trim()
    await chipsGroup.getByRole("button").first().click()
    await expect(timeline.getByText(firstPrompt, { exact: true })).toBeVisible()
    await expect(
      timeline.getByText("模板任务回复成功", { exact: true }),
    ).toBeVisible()
    await expect(page.getByRole("group", { name: "快捷任务" })).toHaveCount(0)
    expect(
      stubCalls.some(
        (entry) =>
          entry.path === "/v1/chat/completions" &&
          entry.authorization === `Bearer ${apiKey}`,
      ),
    ).toBe(true)

    // Idempotent UX: hub shows 继续私聊 and template bot count stays 1.
    await openAgentsNav(page).click()
    await expect(
      page.getByRole("button", { name: "继续私聊 通用助理" }),
    ).toBeVisible()
    const dirAfter = (await (
      await page.request.get("/api/v1/agents")
    ).json()) as { items: { sourceTemplateId?: string }[] }
    expect(
      dirAfter.items.filter(
        (item) => item.sourceTemplateId === "general-assistant",
      ).length,
    ).toBe(1)

    // Custom copy creates an independent extra bot.
    await page.getByRole("button", { name: "基于模板自定义 通用助理" }).click()
    const customDialog = page.getByRole("dialog")
    await customDialog.getByLabel("智能体名称").fill("通用助理副本")
    await customDialog.getByLabel("职责简介").fill("用于受控生产流程")
    await customDialog.getByLabel("上传自定义头像").setInputFiles({
      name: "bot.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        "base64",
      ),
    })
    await customDialog.getByRole("button", { name: "保存智能体" }).click()
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await expect(
      page.getByText("通用助理副本", { exact: true }).first(),
    ).toBeVisible()

    await expect(
      page.getByText("用于受控生产流程", { exact: true }),
    ).toBeVisible()
    const copied = (
      await (await page.request.get("/api/v1/agents")).json()
    ).items.find((item: { name: string }) => item.name === "通用助理副本")
    expect(copied?.avatarAttachmentId).toBeTruthy()

    // 拉入群 dialog requires data notice confirmation and invites bot into group.
    await page
      .getByRole("button", { name: "将 通用助理 拉入群", exact: true })
      .click()
    const inviteDialog = page.getByRole("dialog")
    await inviteDialog
      .getByLabel("选择群组")
      .selectOption({ label: "模板协作群" })
    const confirmBtn = inviteDialog.getByRole("button", {
      name: "确认拉入群聊",
    })
    await expect(confirmBtn).toBeDisabled()
    await inviteDialog.getByLabel("确认群内智能体数据告知").check()
    await expect(confirmBtn).toBeEnabled()
    await confirmBtn.click()
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await expect(
      page.getByRole("heading", { name: "模板协作群", exact: true }),
    ).toBeVisible()

    const gDetail = (await (
      await page.request.get(`/api/v1/conversations/${group.id}`)
    ).json()) as { members: { name: string }[] }
    expect(gDetail.members.some((m) => m.name === "通用助理")).toBe(true)

    // No-model UI guide (intercept directory response to simulate empty catalog and no connections).
    await page.route("**/api/v1/agents", async (route) => {
      if (route.request().method() !== "GET") return route.continue()
      const response = await route.fetch()
      const body = (await response.json()) as Record<string, unknown>
      await route.fulfill({
        response,
        json: { ...body, models: [], connections: [] },
      })
    })
    try {
      await page.goto("/workspace")
      await openAgentsNav(page).click()
      await expect(
        page.getByRole("button", { name: "新建智能体", exact: true }),
      ).toBeDisabled()
      const guideLink = page
        .getByRole("link", { name: "前往模型与密钥设置" })
        .first()
      await expect(guideLink).toBeVisible()
      await guideLink.click()
      await expect(page).toHaveURL(/\/settings\?tab=models$/)
      await expect(
        page.getByRole("button", { name: "模型与密钥", exact: true }),
      ).toHaveAttribute("aria-pressed", "true")
    } finally {
      await page.unroute("**/api/v1/agents")
    }
  } catch (error) {
    console.error("MS6-01 templates E2E original error:", error)
    throw error
  } finally {
    await worker.close().catch(() => undefined)
    stub.stop(true)
    await database.close()
  }
})
