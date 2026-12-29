import { expect, type Page, test } from "@playwright/test"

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
}

test("two users exchange images and files privately and enforce mobile layout and download ACL", async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000)
  const bobContext = await browser.newContext({
    baseURL: "http://127.0.0.1:3300",
    viewport: { width: 390, height: 844 },
  })
  const carolContext = await browser.newContext({
    baseURL: "http://127.0.0.1:3300",
  })
  const bob = await bobContext.newPage()
  const carol = await carolContext.newPage()
  try {
    await register(bob, "M7 Bob")
    await register(carol, "M7 Carol")
    await register(page, "M7 Alice")

    await bob.goto("/profile")
    const actorId = await bob.locator("code").first().textContent()
    if (!actorId) throw new Error("Missing actor ID on profile")
    await bob.goto("/workspace")
    await expect(bob.getByText("实时连接正常")).toBeVisible()

    await page.getByRole("button", { name: "新建会话" }).click()
    await page.getByText("通过成员 ID 发起私聊", { exact: true }).click()
    await page.getByLabel("对方的成员 ID").fill(actorId)
    await page.getByRole("button", { name: "发起私聊" }).click()
    await expect(
      page.getByRole("textbox", { name: "消息", exact: true }),
    ).toBeVisible()

    await page.locator('input[type="file"]').setInputFiles([
      {
        name: "avatar pixel.png",
        mimeType: "image/png",
        buffer: pngBuffer,
      },
      {
        name: "notes.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("FlockAI private file content\n"),
      },
    ])

    const pendingGroup = page.getByLabel("待发送附件")
    await expect(pendingGroup.getByText("已就绪")).toHaveCount(2)
    await page.getByRole("button", { name: "发送", exact: true }).click()

    await expect(page.getByText("已就绪")).toHaveCount(0)
    const image = page.getByRole("img", { name: "avatar pixel.png" })
    await expect(image).toBeVisible()
    await expect(
      page.getByText("notes.txt", { exact: true }).first(),
    ).toBeVisible()

    await bob
      .getByRole("button", { name: /M7 Alice/ })
      .first()
      .click()
    const bobImage = bob.getByRole("img", { name: "avatar pixel.png" })
    await expect(bobImage).toBeVisible()
    await expect
      .poll(async () =>
        bobImage.evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBe(1)

    await bob.getByRole("button", { name: "返回会话" }).click()
    await expect(
      bob.getByRole("button", { name: /M7 Alice/ }).first(),
    ).toBeVisible()
    await bob
      .getByRole("button", { name: /M7 Alice/ })
      .first()
      .click()

    const fileHref = await page
      .locator('a[download]:has-text("notes.txt")')
      .getAttribute("href")
    if (!fileHref) throw new Error("Missing attachment download link")
    const aliceDownload = await page.context().request.get(fileHref)
    expect(aliceDownload.status()).toBe(200)
    expect(await aliceDownload.text()).toBe("FlockAI private file content\n")

    const bobDownload = await bobContext.request.get(fileHref)
    expect(bobDownload.status()).toBe(200)

    const imageHref = await page
      .locator('a[aria-label="下载 avatar pixel.png"]')
      .first()
      .getAttribute("href")
    if (!imageHref) throw new Error("Missing image link")
    const bobImageDownload = await bobContext.request.get(imageHref)
    expect(bobImageDownload.status()).toBe(200)
    expect(Buffer.from(await bobImageDownload.body()).equals(pngBuffer)).toBe(
      true,
    )

    const carolDownload = await carolContext.request.get(imageHref)
    expect(carolDownload.status()).toBe(404)

    expect(
      await bob.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)

    await page.locator('input[type="file"]').setInputFiles({
      name: "fake.png",
      mimeType: "image/png",
      buffer: Buffer.from("<script>alert(1)</script>"),
    })
    await expect(page.getByText("文件内容与声明的类型不符。")).toBeVisible()
    await expect(
      page.getByRole("button", { name: "发送", exact: true }),
    ).toBeDisabled()
    await page.getByRole("button", { name: "移除附件 fake.png" }).click()
    await expect(page.getByText("文件内容与声明的类型不符。")).toHaveCount(0)
    await expect(
      page.getByRole("button", { name: "添加图片或文件" }),
    ).toBeEnabled()
  } finally {
    await bobContext.close()
    await carolContext.close()
  }
})
