import { expect, type Page, test } from "@playwright/test"

const origin = "http://127.0.0.1:3300"
const initialPassword = "SettingsStart123!"

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page.getByLabel("密码", { exact: true }).fill(initialPassword)
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
  await expect(page.getByText("实时连接正常").first()).toBeVisible()
  const res = await page.request.get("/api/v1/me")
  return ((await res.json()) as { user: { email: string } }).user.email
}

test("MS6-06 settings center: notifications/sound, privacy notice, security sessions/password and bilingual switch", async ({
  browser,
}) => {
  test.setTimeout(120_000)

  const grantedContext = await browser.newContext({ baseURL: origin })
  await grantedContext.addInitScript(() => {
    const calls: { title: string; body: string }[] = []
    ;(
      window as unknown as {
        __testNotificationCalls: { title: string; body: string }[]
      }
    ).__testNotificationCalls = calls
    class TestNotification {
      static permission = "granted"
      static async requestPermission() {
        return "granted"
      }
      onclick: (() => void) | null = null
      constructor(title: string, options?: { body?: string }) {
        calls.push({ title, body: options?.body ?? "" })
      }
      close() {}
    }
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: TestNotification,
    })
  })
  const otherDeviceContext = await browser.newContext({ baseURL: origin })
  const freshContext = await browser.newContext({ baseURL: origin })

  try {
    const main = await grantedContext.newPage()
    const pageErrors: string[] = []
    main.on("pageerror", (err) => pageErrors.push(String(err)))
    await register(main, "设置中心甲")

    // 1. Notifications & Sound with real browser notification permission granted.
    await main.goto("/settings?tab=notifications")
    await expect(main.getByText("浏览器已允许通知").first()).toBeVisible()
    const desktopToggle = main.getByLabel("接收新消息桌面通知")
    await expect(desktopToggle).not.toBeChecked()
    await desktopToggle.check()
    await expect
      .poll(() =>
        main.evaluate(() =>
          localStorage.getItem("flockai.desktopNotifications"),
        ),
      )
      .toBe("true")
    await desktopToggle.uncheck()
    await expect
      .poll(() =>
        main.evaluate(() =>
          localStorage.getItem("flockai.desktopNotifications"),
        ),
      )
      .toBe("false")
    await desktopToggle.check()

    await main.getByRole("button", { name: "发送测试通知" }).click()
    await expect(
      main.getByText("已向浏览器请求发送一条测试通知。"),
    ).toBeVisible()
    await expect
      .poll(() =>
        main.evaluate(
          () =>
            (
              window as unknown as {
                __testNotificationCalls: { title: string; body: string }[]
              }
            ).__testNotificationCalls.length,
        ),
      )
      .toBe(1)

    const soundToggle = main.getByLabel("收到新消息时播放提示音")
    await expect(soundToggle).toBeChecked()
    await soundToggle.uncheck()
    await expect
      .poll(() =>
        main.evaluate(() => localStorage.getItem("flockai.soundEnabled")),
      )
      .toBe("false")
    await soundToggle.check()
    await main.getByRole("button", { name: "试听提示音" }).click()
    await expect(main.getByText("免打扰说明")).toBeVisible()

    // 2. Privacy & bot data notice section alongside typing switch.
    await main.getByRole("button", { name: "隐私", exact: true }).click()
    await expect(main.getByLabel("显示与发送正在输入状态")).toBeVisible()
    await expect(main.getByText("隐私与智能体数据说明")).toBeVisible()
    await expect(main.getByText("传输与存储边界")).toBeVisible()
    await expect(main.getByText("智能体读取哪些内容")).toBeVisible()

    // 3. Account security: multi-session list, wrong password error, real password change revoking others.
    const email = await main.evaluate(async () => {
      const r = await fetch("/api/v1/me")
      return ((await r.json()) as { user: { email: string } }).user.email
    })
    const second = await otherDeviceContext.newPage()
    await second.goto("/login")
    await second.getByLabel("邮箱").fill(email)
    await second.getByLabel("密码", { exact: true }).fill(initialPassword)
    await second.getByRole("button", { name: "登录", exact: true }).click()
    await second.waitForURL("**/workspace")
    expect((await otherDeviceContext.request.get("/api/v1/me")).status()).toBe(
      200,
    )

    await main.goto("/settings?tab=security")
    await expect(main.getByText("当前设备").first()).toBeVisible()
    await expect
      .poll(async () => main.locator("li[data-session-id]").count())
      .toBeGreaterThanOrEqual(2)

    await main.getByLabel("当前密码").fill("WrongCurrent999!")
    await main.getByLabel("新密码", { exact: true }).fill("BrandNewPass456!")
    await main.getByLabel("确认新密码").fill("BrandNewPass456!")
    await main.getByRole("button", { name: "确认修改密码" }).click()
    await expect(main.getByText("当前密码不正确，请重新输入。")).toBeVisible()

    await main.getByLabel("当前密码").fill(initialPassword)
    await main.getByLabel("新密码", { exact: true }).fill("BrandNewPass456!")
    await main.getByLabel("确认新密码").fill("BrandNewPass456!")
    await expect(
      main.getByLabel("修改密码后退出其他设备上的会话"),
    ).toBeChecked()
    await main.getByRole("button", { name: "确认修改密码" }).click()
    await expect(main.getByText("密码已修改。")).toBeVisible()
    await expect.poll(() => main.locator("li[data-session-id]").count()).toBe(1)

    // Revoked other device's session cookie no longer authenticates.
    expect((await otherDeviceContext.request.get("/api/v1/me")).status()).toBe(
      401,
    )

    // Current browser session stays signed in; new password can sign in a fresh browser.
    expect((await main.request.get("/api/v1/me")).status()).toBe(200)
    const fresh = await freshContext.newPage()
    await fresh.goto("/login")
    await fresh.getByLabel("邮箱").fill(email)
    await fresh.getByLabel("密码", { exact: true }).fill("BrandNewPass456!")
    await fresh.getByRole("button", { name: "登录", exact: true }).click()
    await fresh.waitForURL("**/workspace")

    // 4. Language switch: Chinese -> English live without tab reset, persists reload, back to Chinese.
    await main.goto("/settings?tab=language")
    await main.getByRole("radio", { name: "English", exact: true }).check()
    await expect(main.locator("html")).toHaveAttribute("lang", "en")
    expect(
      await main.evaluate(() => localStorage.getItem("flockai.locale")),
    ).toBe("en")
    const languageTabButton = main.getByRole("button", {
      name: "Language",
      exact: true,
    })
    await expect(languageTabButton).toHaveAttribute("aria-pressed", "true")
    await expect(
      main.getByRole("button", { name: "Account Security", exact: true }),
    ).toBeVisible()

    await main
      .getByRole("navigation", { name: "Workspace sections" })
      .getByRole("button", { name: "Chats", exact: true })
      .click()
    await expect(main).toHaveURL(/\/workspace$/)
    await expect(
      main.getByRole("button", { name: "All", exact: true }).first(),
    ).toBeVisible()

    await main.reload()
    await expect(
      main.getByRole("button", { name: "All", exact: true }).first(),
    ).toBeVisible()

    await main.goto("/settings?tab=language")
    await expect(
      main.getByRole("radio", { name: "English", exact: true }),
    ).toBeChecked()
    await main.getByRole("radio", { name: "简体中文", exact: true }).check()
    await expect(main.locator("html")).toHaveAttribute("lang", "zh-CN")
    await expect(
      main.getByRole("button", { name: "语言", exact: true }),
    ).toHaveAttribute("aria-pressed", "true")

    expect(pageErrors).toEqual([])
  } finally {
    await Promise.all([
      grantedContext.close().catch(() => undefined),
      otherDeviceContext.close().catch(() => undefined),
      freshContext.close().catch(() => undefined),
    ])
  }
})
