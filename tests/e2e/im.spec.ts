import { expect, type Page, test } from "@playwright/test"

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page.getByLabel("密码", { exact: true }).fill("IM test password 123")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
}

async function send(page: Page, text: string) {
  await page.getByRole("textbox", { name: "消息", exact: true }).fill(text)
  await page.getByRole("button", { name: "发送", exact: true }).click()
}

test("two users share a private conversation and recover messages after a disconnect", async ({
  browser,
  page,
}) => {
  const other = await browser.newContext({
    baseURL: "http://127.0.0.1:3300",
    viewport: { width: 390, height: 844 },
  })
  const bob = await other.newPage()
  let blocked = false
  let disconnect: (() => void) | undefined

  await bob.routeWebSocket("**/api/v1/ws", (route) => {
    if (blocked) {
      route.close({ code: 1012 })
      return
    }
    route.connectToServer()
    disconnect = () => route.close({ code: 1012 })
  })

  try {
    await register(bob, "M2 Bob")
    await bob.getByRole("link", { name: "个人资料" }).click()
    await expect(bob.getByRole("button", { name: "复制成员 ID" })).toBeVisible()
    const actorId = await bob.locator("code").textContent()
    if (!actorId) throw new Error("No actor ID shown on profile")
    await bob.getByRole("link", { name: "工作区", exact: true }).click()
    await expect(bob.getByText("实时连接正常")).toBeVisible()

    await register(page, "M2 Alice")
    await expect(page.getByText("实时连接正常")).toBeVisible()
    const newConversation = page.getByRole("button", { name: "新建会话" })
    await newConversation.click()
    const dialog = page.getByRole("dialog", { name: "新建会话" })
    await expect(dialog).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(newConversation).toBeFocused()
    await newConversation.click()
    await page.getByText("通过成员 ID 发起私聊", { exact: true }).click()
    await page.getByLabel("对方的成员 ID").fill(actorId)
    const creation = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/conversations") &&
        response.request().method() === "POST",
      { timeout: 6000 },
    )
    await page.getByRole("button", { name: "发起私聊" }).click()
    expect((await creation).status()).toBe(200)
    await expect(dialog).toHaveCount(0)
    await expect(bob.getByRole("button", { name: "M2 Alice" })).toBeVisible()
    await bob.getByRole("button", { name: "群聊", exact: true }).click()
    await expect(bob.getByRole("button", { name: "M2 Alice" })).toHaveCount(0)
    await bob.getByRole("button", { name: "私聊", exact: true }).click()
    await bob.getByLabel("筛选已加载会话").fill("不存在的会话")
    await expect(bob.getByText("当前没有符合条件的会话。")).toBeVisible()
    await bob.getByLabel("筛选已加载会话").fill("m2 alice")
    await bob.getByRole("button", { name: "M2 Alice" }).click()

    await send(page, "Alice 已上线")
    await expect(
      bob
        .getByRole("list", { name: "消息时间轴" })
        .getByText("Alice 已上线", { exact: true }),
    ).toBeVisible()
    await send(bob, "Bob 已收到")
    await expect(
      page
        .getByRole("list", { name: "消息时间轴" })
        .getByText("Bob 已收到", { exact: true }),
    ).toBeVisible()

    blocked = true
    disconnect?.()
    await expect(bob.getByText("连接中断，正在重连")).toBeVisible()
    await send(page, "离线期间第一条")
    await send(page, "离线期间第二条")
    await expect(
      page.locator("li[data-seq]").filter({ hasText: "离线期间第二条" }),
    ).toBeVisible()
    await expect(
      bob
        .getByRole("list", { name: "消息时间轴" })
        .getByText("离线期间第一条", { exact: true }),
    ).toHaveCount(0)
    blocked = false

    await expect(bob.getByText("实时连接正常")).toBeVisible({ timeout: 15_000 })
    await expect(bob.locator("li[data-seq]")).toHaveCount(4)
    const received = bob.locator("li[data-seq]")
    expect(
      await received.evaluateAll((items) =>
        items.map((item) => item.getAttribute("data-seq")),
      ),
    ).toEqual(["1", "2", "3", "4"])
    await expect(
      bob
        .getByRole("list", { name: "消息时间轴" })
        .getByText("离线期间第一条", { exact: true }),
    ).toHaveCount(1)

    const ids: string[] = []
    await page.route("**/api/v1/conversations/*/messages", async (route) => {
      if (route.request().method() !== "POST") return route.continue()
      ids.push(route.request().postDataJSON().clientMessageId)
      if (ids.length === 1) return route.abort()
      await route.continue()
    })
    await send(page, "测试重试")
    await expect(page.getByRole("button", { name: "重试发送" })).toBeVisible()
    await expect(
      page.locator("li[data-seq]").filter({ hasText: "测试重试" }),
    ).toHaveCount(0)
    await page.getByRole("button", { name: "重试发送" }).click()
    await expect(
      bob
        .getByRole("list", { name: "消息时间轴" })
        .getByText("测试重试", { exact: true }),
    ).toHaveCount(1)
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])

    await bob.getByRole("button", { name: "返回会话" }).click()
    await expect(bob.getByRole("button", { name: "M2 Alice" })).toBeVisible()
    await bob.reload()
    await bob.getByRole("button", { name: "M2 Alice" }).click()
    await expect(bob.locator("li[data-seq]")).toHaveCount(5)
    expect(
      await bob.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
  } finally {
    await other.close()
  }
})
