import { expect, type Page, request as apiRequest } from "@playwright/test"
import { chromium } from "@playwright/test"

const baseUrl = (process.env.BASE_URL ?? "http://127.0.0.1:3000").replace(
  /\/$/,
  "",
)
const ignoreHTTPSErrors = process.env.SELF_SIGNED_TLS === "1"
const screenshotPath = process.env.SCREENSHOT_PATH

const pngBuffer = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)

async function register(page: Page, name: string) {
  await page.goto(`${baseUrl}/register`)
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page
    .getByLabel("密码", { exact: true })
    .fill("Deployment smoke password 123")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL(`${baseUrl}/workspace`)
  await expect(page.getByText("实时连接正常")).toBeVisible()
}

async function becomeFriends(requester: Page, recipient: Page, name: string) {
  await requester.getByRole("button", { name: "联系人", exact: true }).click()
  await requester.getByLabel("显示名或 Actor ID").fill(name)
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

async function main() {
  const checks: string[] = []
  const req = await apiRequest.newContext({
    baseURL: baseUrl,
    ignoreHTTPSErrors,
  })
  try {
    const health = await req.get("/api/v1/healthz")
    expect(health.status()).toBe(200)
    const ready = await req.get("/api/v1/readyz")
    expect(ready.status()).toBe(200)
    checks.push("healthz + readyz over deployment origin")
  } finally {
    await req.dispose()
  }

  const browser = await chromium.launch({ headless: true })
  const suffix = crypto.randomUUID().slice(0, 6)
  const aliceName = `Smoke Alice ${suffix}`
  const bobName = `Smoke Bob ${suffix}`
  const carolName = `Smoke Carol ${suffix}`
  const groupName = `冒烟群 ${suffix}`
  const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = []
  try {
    const makeUser = async (name: string) => {
      const context = await browser.newContext({
        baseURL: baseUrl,
        ignoreHTTPSErrors,
        viewport: { width: 1440, height: 900 },
      })
      contexts.push(context)
      const page = await context.newPage()
      await register(page, name)
      return { context, page }
    }
    const alice = await makeUser(aliceName)
    const bob = await makeUser(bobName)
    const carol = await makeUser(carolName)

    // Direct private chat over HTTPS + WSS realtime.
    const bobMeResponse = await bob.context.request.get(`${baseUrl}/api/v1/me`)
    expect(bobMeResponse.status()).toBe(200)
    const bobMe = (await bobMeResponse.json()) as { actor: { id: string } }
    const bobActorId = bobMe.actor.id
    await alice.page.goto(`${baseUrl}/workspace`)
    await expect(alice.page.getByText("实时连接正常")).toBeVisible()
    await alice.page.getByRole("button", { name: "新建会话" }).click()
    await alice.page
      .getByText("通过 Actor ID 发起私聊", { exact: true })
      .click()
    await alice.page.getByLabel("对方的 Actor ID").fill(bobActorId)
    await alice.page.getByRole("button", { name: "发起私聊" }).click()
    await expect(
      alice.page.getByRole("textbox", { name: "消息", exact: true }),
    ).toBeVisible()
    await send(alice.page, "私聊 HTTPS 实时消息")
    await bob.page
      .getByRole("button", { name: new RegExp(aliceName) })
      .first()
      .click()
    await expect(
      bob.page.getByText("私聊 HTTPS 实时消息", { exact: true }),
    ).toBeVisible()
    await send(bob.page, "收到私聊")
    await expect(
      alice.page.getByText("收到私聊", { exact: true }),
    ).toBeVisible()
    checks.push("direct chat over HTTPS with WSS realtime push")

    // Group chat and attachments in group.
    await becomeFriends(alice.page, bob.page, bobName)
    await alice.page.getByRole("button", { name: "新建会话" }).click()
    await alice.page.locator("summary").filter({ hasText: "创建群聊" }).click()
    await alice.page.getByLabel("群名称").fill(groupName)
    await alice.page.getByRole("checkbox", { name: bobName }).check()
    await alice.page
      .getByRole("button", { name: "创建群聊", exact: true })
      .click()
    await expect(
      alice.page.getByRole("heading", { name: groupName }),
    ).toBeVisible()
    await bob.page.getByRole("button", { name: groupName }).click()

    await alice.page.locator('input[type="file"]').setInputFiles({
      name: "部署冒烟像素.png",
      mimeType: "image/png",
      buffer: pngBuffer,
    })
    await expect(
      alice.page.getByLabel("待发送附件").getByText("已就绪"),
    ).toBeVisible()
    await send(alice.page, "群聊图片附件验证")

    await expect(
      bob.page.getByRole("img", { name: "部署冒烟像素.png" }),
    ).toBeVisible()
    await expect
      .poll(async () =>
        bob.page
          .getByRole("img", { name: "部署冒烟像素.png" })
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBe(1)
    checks.push("group chat with image upload, shared preview over HTTPS")

    const downloadUrl = await bob.page
      .locator('a[aria-label^="查看原图"]')
      .first()
      .getAttribute("href")
    if (!downloadUrl) throw new Error("Missing attachment download link")
    const fullDownloadUrl = new URL(downloadUrl, baseUrl).href
    const bobDownload = await bob.context.request.get(fullDownloadUrl)
    expect(bobDownload.status()).toBe(200)
    expect(Buffer.from(await bobDownload.body()).equals(pngBuffer)).toBe(true)
    const carolDownload = await carol.context.request.get(fullDownloadUrl)
    expect(carolDownload.status()).toBe(404)
    checks.push("authorized group download and non-member 404 ACL")

    if (screenshotPath) {
      await alice.page
        .getByText("群聊图片附件验证", { exact: true })
        .scrollIntoViewIfNeeded()
      await alice.page.screenshot({
        path: screenshotPath,
        type: "jpeg",
        quality: 86,
      })
      checks.push(`screenshot saved to ${screenshotPath}`)
    }
    console.log(JSON.stringify({ ok: true, baseUrl, checks }, null, 2))
  } finally {
    for (const context of contexts) await context.close()
    await browser.close()
  }
}

void main().catch((error) => {
  console.error(error)
  process.exit(1)
})
