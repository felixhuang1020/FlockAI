import { expect, type Page, test } from "@playwright/test"
import { primaryBotPreset } from "../../packages/protocol/src/index"

const origin = "http://127.0.0.1:3300"

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page.getByLabel("密码", { exact: true }).fill("Primary E2E pass 123!")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
  await expect(page.getByText("实时连接正常").first()).toBeVisible()
}

test("MS7-01 first entry auto-ensures primary bot once, supports rename, never resurrects on ensure and re-enables manually", async ({
  page,
}) => {
  test.setTimeout(120_000)
  page.setDefaultTimeout(15_000)
  const pageErrors: string[] = []
  page.on("pageerror", (e) => pageErrors.push(String(e)))

  await register(page, "主智能体体验甲")

  // 1. Auto ensure on first workspace entry creates pinned 小福 conversation.
  const initialRow = page
    .getByRole("button", { name: "小福", exact: true })
    .first()
  await expect(initialRow).toBeVisible()
  await initialRow.click()
  await expect(
    page.getByRole("heading", { name: "小福", exact: true }),
  ).toBeVisible()
  await expect(
    page
      .getByRole("list", { name: "消息时间轴" })
      .getByText(primaryBotPreset.welcomeMessage, { exact: true }),
  ).toBeVisible({ timeout: 15_000 })
  await expect(
    page.getByText("主智能体", { exact: true }).first(),
  ).toBeVisible()
  const composer = page.getByRole("textbox", { name: "消息", exact: true })
  await expect(composer).toBeEnabled()

  const directory = (await (
    await page.request.get("/api/v1/agents")
  ).json()) as {
    items: { id: string; isPrimary?: boolean; enabled: boolean }[]
  }
  const primary = directory.items.find((item) => item.isPrimary)
  expect(primary).toBeDefined()
  const primaryId = primary?.id ?? ""
  const convListBefore = (await (
    await page.request.get("/api/v1/conversations?scope=all")
  ).json()) as {
    items: { id: string; title?: string; peer?: { name: string } }[]
  }
  const primaryConv = convListBefore.items.find(
    (item) => item.peer?.name === "小福",
  )
  expect(primaryConv).toBeDefined()
  const conversationId = primaryConv?.id ?? ""

  // 2. Pin-once: user unpins via real API -> reload triggers ensure again -> stays unpinned.
  const unpin = await page.request.patch(
    `/api/v1/conversations/${conversationId}/preferences`,
    { data: { pinned: false }, headers: { Origin: origin } },
  )
  expect(unpin.status()).toBe(200)
  await page.reload()
  await expect(page.getByText("实时连接正常").first()).toBeVisible()
  await expect(
    page.getByRole("button", { name: "小福", exact: true }).first(),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "小福", exact: true }),
  ).toHaveCount(1)
  const detailAfter = (await (
    await page.request.get(`/api/v1/conversations/${conversationId}`)
  ).json()) as {
    conversation: { pinned?: boolean }
  }
  expect(detailAfter.conversation.pinned).toBe(false)

  // 3. Rename primary via normal hub edit dialog -> keeps primary badge and updates conversation list.
  await page.getByRole("button", { name: "智能体", exact: true }).click()
  const mine = page.getByRole("region", { name: "我的智能体" })
  await expect(mine.getByText("主智能体", { exact: true })).toBeVisible()
  await mine.getByRole("button", { name: "编辑 小福", exact: true }).click()
  const editDialog = page.getByRole("dialog")
  await editDialog.getByLabel("智能体名称").fill("小福管家")
  await editDialog
    .getByRole("button", { name: "保存智能体", exact: true })
    .click()
  await expect(
    mine.getByRole("button", { name: "编辑 小福管家", exact: true }),
  ).toBeVisible()
  await expect(mine.getByText("主智能体", { exact: true })).toBeVisible()

  // 4. Deactivate via hub UI -> disabled card shows ONLY "重新启用主智能体" button.
  await mine.getByRole("button", { name: "停用", exact: true }).click()
  await mine.getByRole("button", { name: "确认归档？", exact: true }).click()
  await expect(
    mine.getByRole("button", { name: "重新启用主智能体", exact: true }),
  ).toBeVisible()
  await expect(mine.getByRole("button")).toHaveCount(1)

  // 5. Reload triggers auto ensure -> still disabled, no duplicate bot/conversation.
  await page.goto("/workspace")
  await expect(page.getByText("实时连接正常").first()).toBeVisible()
  await expect(
    page.getByRole("button", { name: "小福管家", exact: true }),
  ).toHaveCount(1)
  await page
    .getByRole("button", { name: "小福管家", exact: true })
    .first()
    .click()
  await expect(
    page.getByRole("heading", { name: "小福管家", exact: true }),
  ).toBeVisible()
  await expect(composer).toBeDisabled()
  const chatEnableBtn = page.getByRole("button", {
    name: "重新启用主智能体",
    exact: true,
  })
  await expect(chatEnableBtn).toBeVisible()

  // 6. Manual re-enable from chat banner -> composer enabled again; isPrimary unchanged in API.
  await chatEnableBtn.click()
  await expect(chatEnableBtn).toHaveCount(0)
  await expect(composer).toBeEnabled()

  // 7. Re-disable and verify hub re-enable button also works and restores card actions.
  await page.request.delete(`/api/v1/agents/${primaryId}`, {
    headers: { Origin: origin },
  })
  await page.getByRole("button", { name: "智能体", exact: true }).click()
  await expect(mine.getByRole("button")).toHaveCount(1)
  await mine
    .getByRole("button", { name: "重新启用主智能体", exact: true })
    .click()
  await expect(
    mine.getByRole("button", { name: "与 小福管家 私聊", exact: true }),
  ).toBeVisible()

  // Still exactly one is_primary row in DB directory.
  const finalDir = (await (
    await page.request.get("/api/v1/agents")
  ).json()) as {
    items: { isPrimary?: boolean }[]
  }
  expect(finalDir.items.filter((i) => i.isPrimary)).toHaveLength(1)
  expect(pageErrors).toEqual([])
})
