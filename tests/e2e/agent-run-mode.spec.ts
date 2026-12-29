import { openDatabase } from "@flockai/database"
import { expect, test } from "@playwright/test"
import { testDatabaseUrl } from "../test-database"
import { createAgentRunStore } from "@flockai/database"
import { agentLimitsSchema } from "@flockai/protocol"
import { createWorkerModelResolver } from "../../apps/worker/src/resolve-model"
import { createAgentWorker } from "../../apps/worker/src/worker"

const origin = "http://127.0.0.1:3300"
const masterSecret = "m7-6-e2e-master-secret-0123456789abcdef"
const apiKey = "sk-mode-e2e-key-12345678"

function sseLine(value: unknown) {
  return `data: ${JSON.stringify(value)}\n\n`
}

test("quick/smart mode capsules persist per conversation and change tools sent to real model requests", async ({
  page,
}) => {
  test.setTimeout(80_000)
  page.setDefaultTimeout(12_000)

  const postBodies: { tools: unknown[] | null }[] = []
  const stub = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url)
      if (req.headers.get("authorization") !== `Bearer ${apiKey}`)
        return Response.json({ error: { message: "bad key" } }, { status: 401 })
      if (url.pathname.endsWith("/models"))
        return Response.json({ data: [{ id: "stub-mode-model" }] })
      if (url.pathname === "/v1/chat/completions") {
        const body = (await req.json()) as { tools?: unknown[] }
        postBodies.push({ tools: body.tools ?? null })
        const base = {
          id: `chat_mode_${postBodies.length}`,
          object: "chat.completion.chunk",
          created: 1700000000,
          model: "stub-mode-model",
        }
        const chunks = [
          sseLine({
            ...base,
            choices: [
              {
                index: 0,
                delta: {
                  role: "assistant",
                  content: `第${postBodies.length}次回复`,
                },
                finish_reason: null,
              },
            ],
          }),
          sseLine({
            ...base,
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            usage: { prompt_tokens: 5, completion_tokens: 4, total_tokens: 9 },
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
    prefix: `flockai-mode-e2e-${crypto.randomUUID()}`,
  })

  try {
    await page.goto("/register")
    await page.getByLabel("显示名").fill("档位体验用户")
    await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
    await page
      .getByLabel("密码", { exact: true })
      .fill("Run mode E2E password 123!")
    await page.getByRole("button", { name: "创建账户" }).click()
    await expect(page).toHaveURL("/workspace")
    await Promise.all([
      worker.ready(),
      expect(page.getByText("实时连接正常").first()).toBeVisible(),
    ])

    const connRes = await page.request.post("/api/v1/model-connections", {
      data: {
        provider: "openai-compatible",
        apiProtocol: "openai-chat",
        label: "档位连接",
        baseUrl: `http://127.0.0.1:${stub.port}/v1`,
        apiKey,
        defaultModel: "stub-mode-model",
      },
      headers: { Origin: origin },
    })
    expect(connRes.ok()).toBe(true)
    const conn = (await connRes.json()) as { id: string }

    const botRes = await page.request.post("/api/v1/agents", {
      data: {
        name: "档位助手",
        instructions: "按当前模式工作。",
        model: {
          provider: "openai-compatible",
          model: "stub-mode-model",
          modelConnectionId: conn.id,
          apiProtocol: "openai-chat",
        },
        textStats: true,
      },
      headers: { Origin: origin },
    })
    expect(botRes.ok()).toBe(true)
    const bot = (await botRes.json()) as { id: string; actorId: string }

    const convRes = await page.request.post("/api/v1/conversations", {
      data: { peerActorId: bot.actorId },
      headers: { Origin: origin },
    })
    const conv = (await convRes.json()) as { id: string }

    await page.goto("/workspace")
    await expect(page.getByText("实时连接正常").first()).toBeVisible()
    await page
      .getByRole("button", { name: "档位助手", exact: true })
      .first()
      .click()

    const modeGroup = page.getByRole("group", { name: "运行模式" })
    await expect(modeGroup).toBeVisible()
    const quickBtn = modeGroup.getByRole("button", {
      name: "快速回答",
      exact: true,
    })
    const smartBtn = modeGroup.getByRole("button", {
      name: "智能协作",
      exact: true,
    })
    await expect(smartBtn).toHaveAttribute("aria-pressed", "true")
    await expect(smartBtn).toBeEnabled()

    await quickBtn.click()
    await expect(quickBtn).toHaveAttribute("aria-pressed", "true")
    await expect(page.getByText(/一次生成、不调用工具/)).toBeVisible()

    // Persisted preference survives reload for this conversation.
    await page.reload()
    await expect(page.getByText("实时连接正常").first()).toBeVisible()
    await expect(page.getByRole("group", { name: "运行模式" })).toBeVisible()
    await expect(
      page
        .getByRole("group", { name: "运行模式" })
        .getByRole("button", { name: "快速回答", exact: true }),
    ).toHaveAttribute("aria-pressed", "true")
    const stored = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("flockai.agentModes") ?? "{}"),
    )
    expect(stored[conv.id]).toBe("quick")

    // Send in quick mode -> worker sends NO tools to model.
    postBodies.length = 0
    const sendBox = page.getByRole("textbox", { name: "消息", exact: true })
    await sendBox.fill("快速模式第一条")
    await page.getByRole("button", { name: "发送", exact: true }).click()
    await expect(
      page
        .getByRole("list", { name: "消息时间轴" })
        .getByText("第1次回复", { exact: true }),
    ).toBeVisible()
    expect(postBodies.length).toBe(1)
    expect(
      postBodies[0]?.tools == null || (postBodies[0]?.tools.length ?? 0) === 0,
    ).toBe(true)

    // Switch to smart mode -> model receives granted tools.
    await page
      .getByRole("group", { name: "运行模式" })
      .getByRole("button", { name: "智能协作", exact: true })
      .click()
    await sendBox.fill("智能模式第二条")
    await page.getByRole("button", { name: "发送", exact: true }).click()
    await expect(
      page
        .getByRole("list", { name: "消息时间轴" })
        .getByText("第2次回复", { exact: true }),
    ).toBeVisible()
    expect(postBodies.length).toBe(2)
    const secondTools = postBodies[1]?.tools ?? []
    expect(secondTools.length).toBeGreaterThan(0)

    // Snapshots record runMode per run.
    const { SQL } = await import("bun")
    const rawSql = new SQL(testDatabaseUrl())
    try {
      const runRows = (await rawSql.unsafe(
        `select (case when jsonb_typeof(configuration) = 'string' then (configuration #>> '{}')::jsonb else configuration end)->>'runMode' as mode from flockai.agent_runs where conversation_id = '${conv.id}' order by created_at asc`,
      )) as { mode: string }[]
      expect(runRows.map((row) => row.mode)).toEqual(["quick", "smart"])
    } finally {
      await rawSql.close()
    }
  } finally {
    await worker.close().catch(() => undefined)
    stub.stop(true)
    await database.close()
  }
})
