import { expect, type Page, test } from "@playwright/test"
import { noModelAgentModel } from "../../packages/protocol/src/index"

const origin = "http://127.0.0.1:3300"

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page.getByLabel("密码", { exact: true }).fill("No model E2E pass 123!")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
  await expect(page.getByText("实时连接正常").first()).toBeVisible()
}

test("MS7-04 primary bot degrades deterministically without any model: guidance, disabled composer, template and manual creation", async ({
  page,
}) => {
  test.setTimeout(150_000)
  page.setDefaultTimeout(20_000)
  const pageErrors: string[] = []
  page.on("pageerror", (e) => pageErrors.push(String(e)))

  await register(page, "无模型体验甲")

  // Simulate a deployment without any usable model: the catalog is empty and
  // the primary bot still carries the placeholder selection.
  await page.route(/\/api\/v1\/agents(\?|$)/, async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue()
      return
    }
    const response = await route.fetch()
    const body = (await response.json()) as {
      items: { id: string; isPrimary?: boolean; model: unknown }[]
      models: unknown[]
      connections: unknown[]
    }
    await route.fulfill({
      status: response.status(),
      contentType: "application/json",
      body: JSON.stringify({
        ...body,
        models: [],
        connections: [],
        items: body.items.map((item) =>
          item.isPrimary
            ? { ...item, model: noModelAgentModel }
            : { ...item, model: noModelAgentModel },
        ),
      }),
    })
  })

  const row = page.getByRole("button", { name: "小福", exact: true }).first()
  await expect(row).toBeVisible()
  await row.click()
  await expect(
    page.getByRole("heading", { name: "小福", exact: true }),
  ).toBeVisible()

  // Deterministic notice card with guidance and a settings link.
  const card = page.getByText("小福暂时无法生成回复", { exact: true })
  await expect(card).toBeVisible({ timeout: 20_000 })
  await expect(
    page.getByText(
      "还没有为小福选定可用模型，因此暂时不能对话。你仍然可以先创建自己的智能体，配置模型后即可使用。",
      { exact: true },
    ),
  ).toBeVisible()
  await expect(
    page.getByRole("link", { name: "前往模型与密钥设置" }).first(),
  ).toBeVisible()
  await page.screenshot({
    path: "docs/images/m7-7-no-model-card.jpg",
    type: "jpeg",
    quality: 88,
  })

  // The composer must not pretend it can send.
  const composer = page.getByRole("textbox", { name: "消息", exact: true })
  await expect(composer).toBeDisabled()
  await expect(
    page.getByText("尚未配置模型，暂不能发送消息", { exact: true }),
  ).toBeVisible()

  // A built-in template can be created in one click even without a model.
  await page
    .getByRole("button", { name: "创建「通用助理」", exact: true })
    .click()
  await expect(
    page.getByText(/已创建「通用助理」/, { exact: false }),
  ).toBeVisible({ timeout: 20_000 })

  const directory = (await (
    await page.request.get("/api/v1/agents")
  ).json()) as { items: { name: string; isPrimary?: boolean }[] }
  expect(directory.items.some((item) => item.name === "通用助理")).toBe(true)

  // Manual creation stays available as well.
  await page
    .getByRole("button", { name: "手动创建智能体", exact: true })
    .click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  await dialog.getByLabel("智能体名称").fill("无模型手工助手")
  await dialog.getByRole("button", { name: "保存智能体", exact: true }).click()
  await expect(dialog).toHaveCount(0, { timeout: 20_000 })

  const afterManual = (await (
    await page.request.get("/api/v1/agents")
  ).json()) as { items: { name: string }[] }
  expect(afterManual.items.some((item) => item.name === "无模型手工助手")).toBe(
    true,
  )

  expect(pageErrors).toEqual([])
})
