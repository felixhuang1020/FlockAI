import { type BrowserContext, expect, type Page, test } from "@playwright/test"

const origin = "http://127.0.0.1:3300"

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

async function makeFriends(a: Page, b: Page) {
  const aId = await actorIdOf(a.context())
  const bId = await actorIdOf(b.context())
  const sent = await a.context().request.post("/api/v1/friendships", {
    data: { actorId: bId },
    headers: { Origin: origin },
  })
  expect(sent.ok()).toBe(true)
  const listRes = await b.context().request.get("/api/v1/friendships")
  const list = (await listRes.json()) as {
    items: { id: string; peer: { actorId: string }; status: string }[]
  }
  const pending = list.items.find(
    (item) => item.peer.actorId === aId && item.status === "pending",
  )
  expect(pending).toBeTruthy()
  const patched = await b
    .context()
    .request.patch(`/api/v1/friendships/${pending?.id}`, {
      data: { status: "accepted" },
      headers: { Origin: origin },
    })
  expect(patched.ok()).toBe(true)
}

test("M7.5 polish interactions: group avatar/preview, two-column group modal, unread divider, long press, recent emoji, context menu and search", async ({
  browser,
  page,
}) => {
  test.setTimeout(100_000)
  page.setDefaultTimeout(10_000)
  const bobContext = await browser.newContext({ baseURL: origin })
  const bob = await bobContext.newPage()
  const suffix = crypto.randomUUID().slice(0, 6)
  const aliceName = `PolishA${suffix}`
  const bobName = `PolishB${suffix}`
  const groupTitle = `打磨群${suffix}`

  try {
    await register(bob, bobName)
    await register(page, aliceName)
    await makeFriends(page, bob)

    // Two-column group creation dialog with selected chips and removable tags.
    await page.getByRole("button", { name: "新建会话" }).click()
    const dialog = page.getByRole("dialog")
    await dialog.getByText("创建群聊", { exact: true }).first().click()
    await dialog.getByLabel("群名称").fill(groupTitle)
    await dialog.getByRole("checkbox", { name: bobName }).check()
    await expect(dialog.getByText("已选 1 人")).toBeVisible()
    await dialog.getByRole("button", { name: `移除成员 ${bobName}` }).click()
    await expect(dialog.getByText("已选 0 人")).toBeVisible()
    await dialog.getByRole("checkbox", { name: bobName }).check()
    await dialog.getByRole("button", { name: "创建群聊", exact: true }).click()
    await expect(
      page.getByRole("textbox", { name: "消息", exact: true }),
    ).toBeVisible()
    await expect(page.getByRole("heading", { name: groupTitle })).toBeVisible()

    const aliceGroupItem = page.getByRole("button", {
      name: groupTitle,
      exact: true,
    })
    await expect(aliceGroupItem).toBeVisible()

    // Switch away to direct chat so group messages arrive unread.
    await page.getByRole("button", { name: "新建会话" }).click()
    await page.getByText("通过成员 ID 发起私聊", { exact: true }).click()
    await page.getByLabel("对方的成员 ID").fill(await actorIdOf(bobContext))
    await page.getByRole("button", { name: "发起私聊" }).click()
    await expect(
      page.getByRole("heading", { name: bobName, exact: true }),
    ).toBeVisible()

    await bob.getByRole("button", { name: groupTitle, exact: true }).click()
    await send(bob, "未读第一条内容")
    await send(bob, "未读第二条内容")

    await aliceGroupItem.click()
    const timeline = page.getByRole("list", { name: "消息时间轴" })
    await expect(
      timeline.getByText("未读第一条内容", { exact: true }),
    ).toBeVisible()
    const divider = page.getByLabel("未读消息").last()
    await expect(divider).toBeVisible()
    await expect(page.getByText("未读消息", { exact: true })).toBeVisible()
    // Divider persists after server read cursor advances (captured on entry).
    await page.waitForTimeout(1200)
    await expect(divider).toBeVisible()

    // Recent emoji appears after using an emoji from search.
    await page.getByRole("button", { name: "选择表情" }).click()
    await page.getByRole("searchbox", { name: "搜索表情" }).fill("咖啡")
    await page.getByRole("button", { name: "☕", exact: true }).click()
    await page.getByRole("button", { name: "选择表情" }).click()
    await page.getByRole("textbox", { name: "消息", exact: true }).fill("")
    await page.getByRole("button", { name: "选择表情" }).click()
    await expect(page.getByText("最近使用", { exact: true })).toBeVisible()
    await expect(
      page
        .getByText("最近使用", { exact: true })
        .locator("..")
        .getByRole("button", { name: "☕", exact: true }),
    ).toBeVisible()
    await page.getByRole("button", { name: "选择表情" }).click()

    // Native right-click on message <li> opens the message menu.
    const firstMsg = timeline
      .locator("li[data-seq]")
      .filter({ hasText: "未读第一条内容" })
      .first()
    await firstMsg.click({ button: "right" })
    const msgMenu = page.getByRole("menu", { name: "消息操作菜单" })
    await expect(msgMenu).toBeVisible()
    await msgMenu.getByRole("menuitem", { name: "引用回复" }).click()
    await expect(page.getByLabel("取消引用")).toBeVisible()
    await page.getByLabel("取消引用").click()

    // In-conversation search highlights keyword and closes on Esc and outside click.
    await page.getByRole("button", { name: "搜索会话内消息" }).click()
    await page
      .getByRole("searchbox", { name: "搜索会话内消息" })
      .fill("未读第一")
    await expect(page.getByRole("listbox").locator("mark").first()).toHaveText(
      "未读第一",
    )
    await page.keyboard.press("Escape")
    await expect(
      page.getByRole("searchbox", { name: "搜索会话内消息" }),
    ).toHaveCount(0)
    await page.getByRole("button", { name: "搜索会话内消息" }).click()
    await expect(
      page.getByRole("searchbox", { name: "搜索会话内消息" }),
    ).toBeVisible()
    await page.mouse.click(20, 120)
    await expect(
      page.getByRole("searchbox", { name: "搜索会话内消息" }),
    ).toHaveCount(0)

    // Markdown message preview strips ** via Bob's list, plus global search via Next rewrite.
    const mdToken = `重点摘要${suffix}`
    const groupList = (await (
      await bob
        .context()
        .request.get("/api/v1/conversations?scope=all&limit=100")
    ).json()) as { items: { id: string; title?: string; type: string }[] }
    const groupConv = groupList.items.find(
      (item) => item.type === "group" && item.title === groupTitle,
    )
    expect(groupConv).toBeTruthy()
    const mdRes = await bob
      .context()
      .request.post(`/api/v1/conversations/${groupConv?.id}/messages`, {
        data: {
          clientMessageId: crypto.randomUUID(),
          text: `**${mdToken}**加粗内容`,
          format: "markdown",
        },
        headers: { Origin: origin },
      })
    expect(mdRes.ok()).toBe(true)
    await expect(
      bob.getByRole("button", { name: groupTitle, exact: true }),
    ).toContainText(`${mdToken}加粗内容`)
    await expect(aliceGroupItem).toContainText(`${mdToken}加粗内容`)
    await expect(aliceGroupItem).not.toContainText("**")

    await page.getByLabel("筛选已加载会话").fill(mdToken)
    const globalSection = page.getByLabel("匹配的消息")
    await expect(globalSection).toBeVisible()
    const globalHit = globalSection.getByRole("button").first()
    await expect(globalHit).toContainText(mdToken)
    await globalHit.click()
    await expect(
      timeline.locator("strong").filter({ hasText: mdToken }).first(),
    ).toBeVisible()

    // Mark unread -> clear unread mark -> archive -> unarchive via context menus.
    await aliceGroupItem.click({ button: "right" })
    const convMenu = page.getByRole("menu", { name: "会话操作菜单" })
    await convMenu.getByRole("menuitem", { name: "标为未读" }).click()
    await expect(convMenu).toHaveCount(0)
    await aliceGroupItem.click({ button: "right" })
    await convMenu.getByRole("menuitem", { name: "清除未读标记" }).click()
    await expect(convMenu).toHaveCount(0)
    await aliceGroupItem.click({ button: "right" })
    await expect(
      convMenu.getByRole("menuitem", { name: "标为未读" }),
    ).toBeVisible()
    await page.keyboard.press("Escape")

    await aliceGroupItem.click({ button: "right" })
    await convMenu.getByRole("menuitem", { name: "归档会话" }).click()
    await expect(convMenu).toHaveCount(0)
    await expect(aliceGroupItem).toHaveCount(0)
    await page.getByRole("button", { name: /查看已归档会话/ }).click()
    const archivedItem = page
      .locator("div.border-t")
      .getByRole("button", { name: groupTitle, exact: true })
    await expect(archivedItem).toBeVisible()
    await archivedItem.click({ button: "right" })
    await expect(
      convMenu.getByRole("menuitem", { name: "移出归档" }),
    ).toBeVisible()
    await convMenu.getByRole("menuitem", { name: "移出归档" }).click()
    await expect(convMenu).toHaveCount(0)
    await expect(archivedItem).toHaveCount(0)
    await page.getByRole("button", { name: /收起已归档会话/ }).click()
    await expect(aliceGroupItem).toBeVisible()

    // Mobile touch long-press opens conversation context menu without selecting/unselecting.
    const mobileContext = await browser.newContext({
      baseURL: origin,
      storageState: await page.context().storageState(),
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    })
    try {
      const mp = await mobileContext.newPage()
      await mp.goto("/workspace")
      const mobileItem = mp.getByRole("button", {
        name: groupTitle,
        exact: true,
      })
      await expect(mobileItem).toBeVisible()
      await mobileItem.evaluate((el) => {
        const touch = new Touch({
          identifier: 1,
          target: el,
          clientX: 60,
          clientY: 160,
        })
        el.dispatchEvent(
          new TouchEvent("touchstart", {
            touches: [touch],
            changedTouches: [touch],
            bubbles: true,
            cancelable: true,
          }),
        )
      })
      await mp.waitForTimeout(700)
      await expect(mp.getByRole("menu", { name: "会话操作菜单" })).toBeVisible()
      await mobileItem.evaluate((el) => {
        el.dispatchEvent(
          new TouchEvent("touchend", { bubbles: true, cancelable: true }),
        )
      })
      // Menu stays open for choosing an action; Escape closes cleanly.
      await mp.keyboard.press("Escape")
    } finally {
      await mobileContext.close().catch(() => undefined)
    }
  } catch (error) {
    console.error("M7.5 polish E2E original error:", error)
    throw error
  } finally {
    await bobContext.close().catch(() => undefined)
  }
})
