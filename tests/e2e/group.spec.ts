import { expect, type Page, test } from "@playwright/test"

const web = "http://127.0.0.1:3300"

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page
    .getByLabel("密码", { exact: true })
    .fill("M3 browser fixture password")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
  await expect(page.getByText("实时连接正常")).toBeVisible()
}

async function becomeFriends(requester: Page, recipient: Page, name: string) {
  await requester.getByRole("button", { name: "联系人", exact: true }).click()
  await requester.getByLabel("显示名或成员 ID").fill(name)
  await requester.getByRole("button", { name: "搜索", exact: true }).click()
  await requester
    .getByRole("listitem")
    .filter({ hasText: name })
    .getByRole("button", { name: "发送好友申请" })
    .click()
  await expect(requester.getByText("等待接受")).toBeVisible()
  await recipient.getByRole("button", { name: "联系人", exact: true }).click()
  await recipient.getByRole("button", { name: "接受", exact: true }).click()
  await expect(
    recipient.getByRole("button", { name: "打开私聊" }),
  ).toBeVisible()
  await recipient.getByRole("button", { name: "会话", exact: true }).click()
  await requester.getByRole("button", { name: "会话", exact: true }).click()
}

async function send(page: Page, text: string) {
  await page.getByRole("textbox", { name: "消息", exact: true }).fill(text)
  await page.getByRole("button", { name: "发送", exact: true }).click()
}

test("friends can form a private group, acknowledge messages, reply and revoke access", async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000)
  const other = await browser.newContext({ baseURL: web })
  const third = await browser.newContext({ baseURL: web })
  const bob = await other.newPage()
  const charlie = await third.newPage()
  const suffix = crypto.randomUUID().slice(0, 6)
  const bobName = `M3 Bob ${suffix}`
  const charlieName = `M3 Charlie ${suffix}`
  const groupName = `小组 ${suffix}`
  try {
    await register(page, `M3 Alice ${suffix}`)
    await register(bob, bobName)
    await register(charlie, charlieName)
    await becomeFriends(page, bob, bobName)
    await becomeFriends(page, charlie, charlieName)

    await page.getByRole("button", { name: "新建会话" }).click()
    await page.locator("summary").filter({ hasText: "创建群聊" }).click()
    await page.getByLabel("群名称").fill(groupName)
    await page.getByRole("checkbox", { name: bobName }).check()
    await page.getByRole("button", { name: "创建群聊", exact: true }).click()
    await expect(page.getByRole("heading", { name: groupName })).toBeVisible()
    await bob.getByRole("button", { name: groupName }).click()

    const imageRequests: string[] = []
    bob.on("request", (req) => {
      if (req.url().startsWith("https://static.example.test/"))
        imageRequests.push(req.url())
    })
    await send(
      page,
      '**阶段一**\n\n[允许链接](https://example.test/)\n\n[禁用链接](javascript:void(0))\n\n![远程图片](https://static.example.test/pixel.png)\n\n<em data-raw-markup="hidden">原始 HTML</em>',
    )
    const first = bob.locator("li[data-seq]").filter({ hasText: "阶段一" })
    await expect(first.locator("strong")).toHaveText("阶段一")
    await expect(first.getByRole("link", { name: "允许链接" })).toHaveAttribute(
      "href",
      "https://example.test/",
    )
    await expect(first.getByRole("link", { name: "禁用链接" })).toHaveCount(0)
    await expect(first.locator("img, [data-raw-markup]")).toHaveCount(0)
    expect(imageRequests).toEqual([])
    await first.scrollIntoViewIfNeeded()
    await expect(page.getByText("1 人已读", { exact: true })).toBeVisible()

    await page.getByRole("button", { name: "群信息", exact: true }).click()
    const bobRow = page
      .getByRole("listitem")
      .filter({ hasText: `${bobName} ·` })
    await bobRow.getByRole("button", { name: "设为管理员" }).click()
    await expect(bobRow).toContainText("管理员")
    await page.getByLabel("邀请好友").selectOption({ label: charlieName })
    await page.getByRole("button", { name: "邀请", exact: true }).click()
    await expect(
      page.getByRole("listitem").filter({ hasText: `${charlieName} · 成员` }),
    ).toBeVisible()
    await charlie.getByRole("button", { name: groupName }).click()
    await expect(charlie.getByText("还没有消息。")).toBeVisible()

    const old = page.locator("li[data-seq]").filter({ hasText: "阶段一" })
    await old.getByRole("button", { name: "回复", exact: true }).click()
    await send(page, "欢迎新成员")
    const reply = charlie
      .locator("li[data-seq]")
      .filter({ hasText: "欢迎新成员" })
    await expect(reply.getByText("引用消息不可见")).toBeVisible()
    await expect(
      charlie
        .getByRole("list", { name: "消息时间轴" })
        .getByText("阶段一", { exact: true }),
    ).toHaveCount(0)

    await bob.getByRole("button", { name: "群信息", exact: true }).click()
    await bob.getByRole("button", { name: `移除 ${charlieName}` }).click()
    await expect(charlie.getByRole("heading", { name: groupName })).toHaveCount(
      0,
    )
    await expect(charlie.getByRole("button", { name: groupName })).toHaveCount(
      0,
    )
    await send(page, "移除后的消息")
    await expect(
      bob
        .getByRole("list", { name: "消息时间轴" })
        .getByText("移除后的消息", { exact: true }),
    ).toBeVisible()
    await expect(
      charlie
        .getByRole("list", { name: "消息时间轴" })
        .getByText("移除后的消息", { exact: true }),
    ).toHaveCount(0)
  } finally {
    await Promise.all([other.close(), third.close()])
  }
})
