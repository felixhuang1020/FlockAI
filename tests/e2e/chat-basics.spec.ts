import { type BrowserContext, expect, type Page, test } from "@playwright/test"

const pngBuffer = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page.getByLabel("密码", { exact: true }).fill("IM test password 123")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
  await expect(page.getByText("实时连接正常").first()).toBeVisible()
}

async function send(page: Page, text: string) {
  await page.getByRole("textbox", { name: "消息", exact: true }).fill(text)
  await page.getByRole("button", { name: "发送", exact: true }).click()
}

async function actorIdOf(context: BrowserContext) {
  const res = await context.request.get("/api/v1/me")
  return ((await res.json()) as { actor: { id: string } }).actor.id
}

async function openDirectViaId(page: Page, targetId: string) {
  await page.getByRole("button", { name: "新建会话" }).click()
  await page.getByText("通过成员 ID 发起私聊", { exact: true }).click()
  await page.getByLabel("对方的成员 ID").fill(targetId)
  await page.getByRole("button", { name: "发起私聊" }).click()
  await expect(
    page.getByRole("textbox", { name: "消息", exact: true }),
  ).toBeVisible()
}

test("M7.5 chat fundamentals work end-to-end in three contexts", async ({
  browser,
  page,
}) => {
  test.setTimeout(90_000)
  const bobContext = await browser.newContext({
    baseURL: "http://127.0.0.1:3300",
  })
  const carolContext = await browser.newContext({
    baseURL: "http://127.0.0.1:3300",
  })
  const bob = await bobContext.newPage()
  const carol = await carolContext.newPage()
  const suffix = crypto.randomUUID().slice(0, 6)
  const aliceName = `M75 Alice ${suffix}`
  const bobName = `M75 Bob ${suffix}`
  const carolName = `M75 Carol ${suffix}`
  const aliceTimeline = page.getByRole("list", { name: "消息时间轴" })
  const bobTimeline = bob.getByRole("list", { name: "消息时间轴" })

  try {
    await register(bob, bobName)
    await register(carol, carolName)
    await register(page, aliceName)

    await page.goto("/")
    await expect(page).toHaveURL(/\/workspace$/)

    await openDirectViaId(page, await actorIdOf(bobContext))

    await send(page, "第一条带预览的消息")
    const bobItem = bob.getByRole("button", { name: aliceName }).first()
    await expect(bobItem).toContainText("第一条带预览的消息")
    await bobItem.click()
    await expect(
      bobTimeline.getByText("第一条带预览的消息", { exact: true }),
    ).toBeVisible()

    await send(bob, "收到预览内容")
    await expect(
      aliceTimeline.getByText("收到预览内容", { exact: true }),
    ).toBeVisible()

    await bobItem.click({ button: "right" })
    await expect(bob.getByRole("menu", { name: "会话操作菜单" })).toBeVisible()
    await bob.getByRole("menuitem", { name: "置顶" }).click()
    await expect(
      bob
        .locator('section[aria-label="置顶"]')
        .getByRole("button", { name: aliceName }),
    ).toBeVisible()

    const aliceMsg = aliceTimeline
      .locator("li[data-seq]")
      .filter({ hasText: "第一条带预览的消息" })
      .first()
    await aliceMsg.hover()
    await aliceMsg.getByRole("button", { name: "回应表情" }).click()
    await aliceMsg.getByRole("button", { name: "👍", exact: true }).click()
    await expect(aliceMsg.getByRole("button", { name: /👍 1/ })).toBeVisible()
    const bobMsg = bobTimeline
      .locator("li[data-seq]")
      .filter({ hasText: "第一条带预览的消息" })
      .first()
    await expect(bobMsg.getByRole("button", { name: /👍 1/ })).toBeVisible()
    await bobMsg.getByRole("button", { name: /👍 1/ }).click()
    await expect(aliceMsg.getByRole("button", { name: /👍 2/ })).toBeVisible()

    await page.getByRole("button", { name: "搜索会话内消息" }).click()
    await page
      .getByRole("searchbox", { name: "搜索会话内消息" })
      .fill("预览内容")
    await page.getByRole("listbox").getByText("收到预览内容").click()
    await expect(
      aliceTimeline.locator('li[class*="bg-mint/80"]').first(),
    ).toContainText("收到预览内容")

    await page.locator('input[type="file"]').setInputFiles({
      name: "lightbox.png",
      mimeType: "image/png",
      buffer: pngBuffer,
    })
    await expect(
      page.getByLabel("待发送附件").getByText("已就绪"),
    ).toBeVisible()
    await page.getByRole("button", { name: "发送", exact: true }).click()
    await expect(
      page.getByRole("button", { name: "查看大图 lightbox.png" }),
    ).toBeVisible()
    await page.getByRole("button", { name: "查看大图 lightbox.png" }).click()
    await expect(page.getByRole("dialog", { name: "图片预览" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog", { name: "图片预览" })).toHaveCount(0)

    await aliceMsg.hover()
    await aliceMsg.getByRole("button", { name: "消息操作菜单" }).click()
    await page.getByRole("menuitem", { name: "撤回" }).click()
    await expect(
      aliceTimeline.getByText("此消息已撤回", { exact: true }).first(),
    ).toBeVisible()
    await expect(
      bobTimeline.getByText("此消息已撤回", { exact: true }).first(),
    ).toBeVisible()
    await expect(
      aliceTimeline.getByText("第一条带预览的消息", { exact: true }),
    ).toHaveCount(0)

    await openDirectViaId(page, await actorIdOf(carolContext))
    await send(page, "Carol 会话里的引用原句")
    const quoteTarget = aliceTimeline
      .locator("li[data-seq]")
      .filter({ hasText: "Carol 会话里的引用原句" })
      .first()
    await quoteTarget.hover()
    await quoteTarget
      .getByRole("button", { name: "回复", exact: true })
      .click({ timeout: 10_000 })
    await expect(page.getByLabel("取消引用")).toBeVisible()
    await send(page, "这是一条引用回复")
    await expect(
      aliceTimeline.getByText("这是一条引用回复", { exact: true }),
    ).toBeVisible()
    await page
      .locator("li[data-seq]")
      .filter({ hasText: "这是一条引用回复" })
      .getByRole("button", { name: "跳转到原消息" })
      .click()
    await expect(quoteTarget).toHaveAttribute("class", /bg-mint/)

    await page.getByRole("button", { name: "选择表情" }).click()
    await page.getByRole("searchbox", { name: "搜索表情" }).fill("咖啡")
    await page.getByRole("button", { name: "☕", exact: true }).click()
    await expect(
      page.getByRole("textbox", { name: "消息", exact: true }),
    ).toHaveValue(/☕/)
    await page.getByRole("textbox", { name: "消息", exact: true }).fill("")
    await page.keyboard.press("Escape")

    await quoteTarget.hover()
    await quoteTarget.getByRole("button", { name: "消息操作菜单" }).click()
    await page.getByRole("menuitem", { name: "选择多条" }).click()
    await expect(page.getByText("已选 1 条", { exact: true })).toBeVisible()
    await page.getByRole("button", { name: "取消多选", exact: true }).click()

    await page.getByRole("button", { name: bobName }).first().click()
    await expect(
      aliceTimeline.getByText("收到预览内容", { exact: true }),
    ).toBeVisible()
    const fwdSource = aliceTimeline
      .locator("li[data-seq]")
      .filter({ hasText: "收到预览内容" })
      .first()
    await fwdSource.hover()
    await fwdSource.getByRole("button", { name: "消息操作菜单" }).click()
    await page.getByRole("menuitem", { name: "转发" }).click()
    const fwdDialog = page.getByRole("dialog", { name: "转发给…" })
    await expect(fwdDialog).toBeVisible()
    await fwdDialog
      .getByRole("button", { name: bobName })
      .click({ timeout: 10_000 })
    await expect(page.getByText(/已转发 1 条消息/)).toBeVisible()

    // Carol receives a live message in Alice-Carol chat.
    await page.getByRole("button", { name: carolName }).first().click()
    await send(page, "给 Carol 的实时验证消息")
    await carol.getByRole("button", { name: aliceName }).first().click()
    await expect(
      carol
        .getByRole("list", { name: "消息时间轴" })
        .getByText("给 Carol 的实时验证消息", { exact: true }),
    ).toBeVisible()

    const bodyText = await page.locator("body").innerText()
    expect(bodyText).not.toContain("Actor ID")
    expect(bodyText).not.toContain("Markdown")
    expect(bodyText).not.toMatch(/\bAgent\b/)

    await page.getByRole("link", { name: "设置", exact: true }).click()
    await expect(page).toHaveURL(/\/settings$/)
    await page.getByRole("button", { name: "外观", exact: true }).click()
    await page.getByRole("radio", { name: "深色" }).check({ force: true })
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.documentElement.classList.contains("dark"),
        ),
      )
      .toBe(true)
    await page.getByRole("radio", { name: "浅色" }).check({ force: true })
    await page.getByRole("button", { name: "快捷键" }).click()
    await expect(page.getByText("键盘快捷键")).toBeVisible()
    await page.getByRole("button", { name: "服务诊断" }).click()
    await expect(page.getByText("服务连接正常")).toBeVisible()
  } catch (error) {
    console.error("M7.5 E2E original error:", error)
    throw error
  } finally {
    await Promise.all([
      bobContext.close().catch(() => undefined),
      carolContext.close().catch(() => undefined),
    ])
  }
})
