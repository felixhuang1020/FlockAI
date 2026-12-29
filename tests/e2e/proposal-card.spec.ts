import { expect, type Page, test } from "@playwright/test"
import { agentLimitsSchema, agentSettingsSchema } from "@flockai/protocol"
import { createAgentRunStore, openDatabase } from "@flockai/database"
import { SQL } from "bun"
import { createWorkerModelResolver } from "../../apps/worker/src/resolve-model"
import { createAgentWorker } from "../../apps/worker/src/worker"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const masterSecret = "m7-6-e2e-master-secret-0123456789abcdef"
const goodKey = "sk-ms73-card-e2e-key-44556677"

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page.getByLabel("密码", { exact: true }).fill("Proposal card E2E 123!")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
  await expect(page.getByText("实时连接正常").first()).toBeVisible()
}

function sseLine(v: unknown) {
  return `data: ${JSON.stringify(v)}\n\n`
}

test("MS7-03 AgentProposalCard confirm/adjust/dismiss, accepted reopen and starter draft never auto-sent", async ({
  page,
}) => {
  test.setTimeout(180_000)
  page.setDefaultTimeout(20_000)

  const toolInputs: Record<string, Record<string, unknown>> = {
    触发提案A: {
      name: "忽略测试小助手",
      description: "用于测试忽略提案流程",
      instructions:
        "仅用于忽略测试的人设内容：擅长把零散笔记整理为结构化要点，并按优先级输出行动清单，折叠态只显示摘要。",
      toolNames: ["text_stats"],
      starterPrompt: "草稿A内容不应自动发送",
    },
    触发提案B: {
      name: "调整前小助手",
      description: "待调整的职责简介",
      instructions: "原始人设：整理长文要点并输出摘要",
      toolNames: ["text_stats"],
      starterPrompt: "首任务：请输出一段测试摘要",
    },
    触发提案C: {
      name: "会议记录小助手",
      description: "整理会议待办与负责人",
      instructions:
        "把会议内容整理为要点清单与行动项，标注每条待办的负责人和截止时间，并补一句行动摘要，便于会后跟进。",
      templateId: "general-assistant",
      toolNames: ["text_stats"],
      starterPrompt: "整理今天会议的待办事项",
    },
  }
  const finalTextByTrigger: Record<string, string> = {
    触发提案A: "回复A已生成提案卡片",
    触发提案B: "回复B已生成提案卡片",
    触发提案C: "回复C已生成提案卡片",
  }
  const offeredProposeFlags: { trigger: string; offered: boolean }[] = []
  let connModelId = ""

  const stub = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url)
      if (req.headers.get("authorization") !== `Bearer ${goodKey}`)
        return Response.json({ error: { message: "bad key" } }, { status: 401 })
      if (req.method === "GET" && url.pathname.endsWith("/models"))
        return Response.json({ data: [{ id: "ms73-card-model" }] })
      if (req.method === "POST" && url.pathname.endsWith("/chat/completions")) {
        const body = (await req.json()) as {
          tools?: { function?: { name?: string } }[]
          messages?: { role: string; content?: unknown }[]
        }
        const offered = (body.tools ?? []).some(
          (t) => t.function?.name === "propose_agent",
        )
        const lastUser = (body.messages ?? [])
          .filter((m) => m.role === "user")
          .at(-1)
        const rawContent = lastUser?.content
        const userText =
          typeof rawContent === "string"
            ? rawContent
            : Array.isArray(rawContent)
              ? rawContent
                  .map((c) =>
                    c && typeof c === "object" && "text" in c
                      ? String((c as { text: unknown }).text)
                      : "",
                  )
                  .join("")
              : ""
        offeredProposeFlags.push({ trigger: userText, offered })
        const triggerKey = Object.keys(toolInputs).find((k) =>
          userText.includes(k),
        )
        const hasToolResult = (body.messages ?? []).some(
          (m) => m.role === "tool",
        )

        const base = {
          id: "chat_ms73",
          object: "chat.completion.chunk",
          created: 1700000000,
          model: "ms73-card-model",
        }
        const usage = {
          prompt_tokens: 12,
          completion_tokens: 10,
          total_tokens: 22,
        }
        if (offered && triggerKey && !hasToolResult) {
          const input = {
            ...toolInputs[triggerKey],
            ...(connModelId ? { modelConnectionId: connModelId } : {}),
          }
          const chunks = [
            sseLine({
              ...base,
              choices: [
                {
                  index: 0,
                  delta: {
                    role: "assistant",
                    tool_calls: [
                      {
                        index: 0,
                        id: `call_proposal_${triggerKey.slice(-1)}`,
                        type: "function",
                        function: { name: "propose_agent", arguments: "" },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            }),
            sseLine({
              ...base,
              choices: [
                {
                  index: 0,
                  delta: {
                    tool_calls: [
                      {
                        index: 0,
                        function: { arguments: JSON.stringify(input) },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            }),
            sseLine({
              ...base,
              choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
              usage,
            }),
            "data: [DONE]\n\n",
          ]
          return new Response(chunks.join(""), {
            headers: { "Content-Type": "text/event-stream" },
          })
        }

        const text =
          offered && triggerKey && hasToolResult
            ? (finalTextByTrigger[triggerKey] ?? "提案已完成")
            : "普通新助手回复成功"
        return new Response(
          [
            sseLine({
              ...base,
              choices: [
                {
                  index: 0,
                  delta: { role: "assistant", content: text },
                  finish_reason: null,
                },
              ],
            }),
            sseLine({
              ...base,
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
              usage,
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
    limits: agentLimitsSchema.parse({ timeoutMs: 30_000 }),
    resolveModel: createWorkerModelResolver({
      db: database.db,
      masterSecret,
      allowPrivateBaseUrl: true,
      env: { AGENT_MODELS: "[]" },
    }),
    proposalContext: { db: database.db, catalog: [] },
    prefix: `flockai-ms73-card-${crypto.randomUUID()}`,
  })

  try {
    await Promise.all([register(page, "提案卡体验甲"), worker.ready()])

    // Bind user's primary bot model to loopback BYOK connection so real SSE stub drives propose_agent.
    const byokRes = await page.request.post("/api/v1/model-connections", {
      data: {
        provider: "openai-compatible",
        apiProtocol: "openai-chat",
        label: "卡片测试模型连接",
        baseUrl: stubUrl,
        apiKey: goodKey,
        defaultModel: "ms73-card-model",
      },
      headers: { Origin: origin },
    })
    expect(byokRes.status()).toBe(201)
    connModelId = ((await byokRes.json()) as { id: string }).id

    const dir = (await (await page.request.get("/api/v1/agents")).json()) as {
      items: {
        id: string
        isPrimary?: boolean
        name: string
        instructions: string
        avatar: string
      }[]
    }
    const primary = dir.items.find((i) => i.isPrimary)
    expect(primary).toBeTruthy()
    const primaryId = primary?.id ?? ""
    const patchBody = {
      name: primary?.name ?? "小福",
      instructions: primary?.instructions ?? "管家",
      model: {
        provider: "openai-compatible",
        model: "ms73-card-model",
        modelConnectionId: connModelId,
        apiProtocol: "openai-chat",
      },
      avatar: primary?.avatar ?? "spark",
      textStats: false,
    }
    expect(agentSettingsSchema.safeParse(patchBody).success).toBe(true)
    expect(
      (
        await page.request.patch(`/api/v1/agents/${primaryId}`, {
          data: patchBody,
          headers: { Origin: origin },
        })
      ).status(),
    ).toBe(200)

    const convList = (await (
      await page.request.get("/api/v1/conversations?scope=all")
    ).json()) as {
      items: {
        id: string
        type: string
        peer?: { agent?: { isPrimary?: boolean } }
      }[]
    }
    const primaryConvId = convList.items.find(
      (i) => i.type === "direct" && i.peer?.agent?.isPrimary,
    )?.id
    expect(primaryConvId).toBeTruthy()

    const openPrimary = async () => {
      const row = page
        .getByRole("button", { name: "小福", exact: true })
        .first()
      await row.click()
      await expect(
        page.getByRole("heading", { name: "小福", exact: true }),
      ).toBeVisible()
    }
    const composer = page.getByRole("textbox", { name: "消息", exact: true })
    const sendTurn = async (text: string) => {
      await composer.fill(text)
      await page.getByRole("button", { name: "发送", exact: true }).click()
    }

    // Turn A: real SSE tool-call -> pending card -> dismiss -> persists across reload.
    await openPrimary()
    await sendTurn("触发提案A")
    const cardA = page
      .locator("[data-proposal-id]")
      .filter({ hasText: "忽略测试小助手" })
    await expect(cardA).toBeVisible({ timeout: 25_000 })
    await expect(cardA).toHaveAttribute("data-status", "pending")
    await expect(
      page
        .getByRole("list", { name: "消息时间轴" })
        .getByText("回复A已生成提案卡片", { exact: true }),
    ).toBeVisible()
    await expect(
      cardA.getByRole("checkbox", { name: "文本统计" }),
    ).toBeChecked()
    await cardA.getByRole("button", { name: "展开完整人设" }).click()
    await expect(
      cardA.getByText(
        "仅用于忽略测试的人设内容：擅长把零散笔记整理为结构化要点，并按优先级输出行动清单，折叠态只显示摘要。",
        { exact: true },
      ),
    ).toBeVisible()
    await cardA.getByRole("button", { name: "忽略", exact: true }).click()
    await expect(cardA).toHaveAttribute("data-status", "dismissed")
    await expect(cardA.getByRole("button", { name: "确认创建" })).toHaveCount(0)

    await page.reload()
    await expect(page.getByText("实时连接正常").first()).toBeVisible()
    const cardAReloaded = page
      .locator("[data-proposal-id]")
      .filter({ hasText: "忽略测试小助手" })
    await expect(cardAReloaded).toHaveAttribute("data-status", "dismissed", {
      timeout: 20_000,
    })
    await expect(
      cardAReloaded.getByRole("button", { name: "确认创建" }),
    ).toHaveCount(0)

    // Turn B: adjust via existing create form prefilled -> creates custom bot, closes proposal, prefills draft.
    await sendTurn("触发提案B")
    const cardB = page
      .locator("[data-proposal-id]")
      .filter({ hasText: "调整前小助手" })
    await expect(cardB).toBeVisible({ timeout: 25_000 })
    const proposalBId = (await cardB.getAttribute("data-proposal-id")) ?? ""
    await cardB.getByRole("button", { name: "调整后再建", exact: true }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByLabel("智能体名称")).toHaveValue("调整前小助手")
    await dialog.getByLabel("智能体名称").fill("调整后小助手")
    await dialog
      .getByRole("button", { name: "保存智能体", exact: true })
      .click()
    await expect(dialog).toHaveCount(0)
    await expect(
      page.getByRole("heading", { name: "调整后小助手", exact: true }),
    ).toBeVisible()
    await expect(composer).toHaveValue("首任务：请输出一段测试摘要")

    const bDir = (await (await page.request.get("/api/v1/agents")).json()) as {
      items: { id: string; name: string; isPrimary?: boolean }[]
    }
    const botB = bDir.items.find((i) => i.name === "调整后小助手")
    expect(botB?.isPrimary).toBe(false)
    expect(
      Number(
        (
          await sql`select count(*)::int as n from flockai.agent_runs where agent_id = ${botB?.id}`
        )[0]?.n,
      ),
    ).toBe(0)
    const pBRow =
      await sql`select status from flockai.agent_proposals where id = ${proposalBId}`
    expect(pBRow[0]?.status).toBe("dismissed")

    // Turn C: confirm creates flat bot and opens chat with starter draft only (zero runs until user clicks send).
    await openPrimary()
    await sendTurn("触发提案C")
    const cardC = page
      .locator("[data-proposal-id]")
      .filter({ hasText: "会议记录小助手" })
    await expect(cardC).toBeVisible({ timeout: 25_000 })
    await expect(cardC.getByText(/基于模板/)).toBeVisible()
    await cardC.getByRole("button", { name: "展开完整人设" }).click()
    await cardC.screenshot({
      path: "docs/images/m7-7-proposal-card.jpg",
      type: "jpeg",
      quality: 88,
    })
    await page.screenshot({
      path: "docs/images/m7-7-proposal-timeline.jpg",
      type: "jpeg",
      quality: 88,
    })
    await cardC.getByRole("button", { name: "确认创建", exact: true }).click()

    await expect(
      page.getByRole("heading", { name: "会议记录小助手", exact: true }),
    ).toBeVisible()
    await expect(composer).toHaveValue("整理今天会议的待办事项")

    const cDir = (await (await page.request.get("/api/v1/agents")).json()) as {
      items: { id: string; name: string; isPrimary?: boolean }[]
    }
    const botC = cDir.items.find((i) => i.name === "会议记录小助手")
    expect(botC?.isPrimary).toBe(false)
    const botCCols = (
      await sql`select is_primary, created_by_agent_id from flockai.agents where id = ${botC?.id}`
    )[0]
    expect(botCCols?.is_primary).toBe(false)
    expect(botCCols?.created_by_agent_id).toBe(primaryId)
    const permsC =
      await sql`select name from flockai.agent_tool_permissions where agent_id = ${botC?.id}`
    expect(permsC.map((r: { name: string }) => r.name)).toEqual(["text_stats"])
    expect(
      Number(
        (
          await sql`select count(*)::int as n from flockai.agent_runs where agent_id = ${botC?.id}`
        )[0]?.n,
      ),
    ).toBe(0)

    // Persisted accepted card shows "已创建 · 去私聊" and idempotently reopens chat with draft still unsent.
    await openPrimary()
    const cardCAfter = page
      .locator(`[data-proposal-id]`)
      .filter({ hasText: "会议记录小助手" })
    await expect(cardCAfter).toHaveAttribute("data-status", "accepted", {
      timeout: 15_000,
    })
    await cardCAfter
      .getByRole("button", { name: "已创建 · 去私聊", exact: true })
      .click()
    await expect(
      page.getByRole("heading", { name: "会议记录小助手", exact: true }),
    ).toBeVisible()
    await expect(composer).toHaveValue("整理今天会议的待办事项")
    expect(
      Number(
        (
          await sql`select count(*)::int as n from flockai.agent_runs where agent_id = ${botC?.id}`
        )[0]?.n,
      ),
    ).toBe(0)

    // Only explicit user click on Send creates first run; new bot is NOT offered propose_agent.
    offeredProposeFlags.length = 0
    await page.getByRole("button", { name: "发送", exact: true }).click()
    await expect(
      page
        .getByRole("list", { name: "消息时间轴" })
        .getByText("普通新助手回复成功", { exact: true }),
    ).toBeVisible({ timeout: 25_000 })
    await expect
      .poll(() =>
        sql`select count(*)::int as n from flockai.agent_runs where agent_id = ${botC?.id}`.then(
          (r) => Number(r[0]?.n),
        ),
      )
      .toBe(1)
    expect(offeredProposeFlags.length).toBeGreaterThan(0)
    expect(offeredProposeFlags.every((f) => !f.offered)).toBe(true)
    void primaryConvId
  } finally {
    await worker.close().catch(() => undefined)
    stub.stop(true)
    await sql.close().catch(() => undefined)
    await database.close()
  }
})
