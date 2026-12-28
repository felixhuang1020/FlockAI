import { expect, type Page, test } from "@playwright/test"

const password = "Browser password 123"

async function register(page: Page, email: string, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(email)
  await page.getByLabel("密码", { exact: true }).fill(password)
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
  await expect(page.getByRole("heading", { name })).toBeVisible()
}

test("two users can authenticate and edit their own profiles", async ({
  browser,
  page,
}) => {
  const a = `${crypto.randomUUID()}@example.test`
  const b = `${crypto.randomUUID()}@example.test`
  const other = await browser.newContext({
    baseURL: "http://127.0.0.1:3300",
    viewport: { width: 390, height: 844 },
  })
  const bob = await other.newPage()
  try {
    await page.goto("/profile")
    await expect(page).toHaveURL("/login")
    await bob.goto("/workspace")
    await expect(bob).toHaveURL("/login")

    await register(page, a, "Alice")
    await register(bob, b, "Bob")
    await bob.reload()
    await expect(bob.getByRole("heading", { name: "Bob" })).toBeVisible()
    expect(
      await bob.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)

    await page.getByRole("link", { name: "个人资料" }).click()
    await page.getByLabel("显示名").fill("Alice updated")
    await page.getByRole("button", { name: "保存资料" }).click()
    await expect(page.locator("form").getByRole("status")).toHaveText(
      "资料已保存。",
    )
    await page.reload()
    await expect(page.getByLabel("显示名")).toHaveValue("Alice updated")

    await bob.getByRole("link", { name: "个人资料" }).click()
    await expect(bob.getByLabel("显示名")).toHaveValue("Bob")
    await expect(bob.getByText(a, { exact: true })).toHaveCount(0)

    await page.getByRole("button", { name: "退出登录" }).click()
    await expect(page).toHaveURL("/login")
    await page.goto("/profile")
    await expect(page).toHaveURL("/login")
    await bob.reload()
    await expect(bob.getByLabel("显示名")).toHaveValue("Bob")

    await page.getByLabel("邮箱").fill(a)
    await page.getByLabel("密码", { exact: true }).fill("Incorrect password")
    await page.getByRole("button", { name: "登录", exact: true }).click()
    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "邮箱或密码错误。",
    )
    await expect(page).toHaveURL("/login")

    await page.getByLabel("密码", { exact: true }).fill(password)
    await page.getByRole("button", { name: "登录", exact: true }).click()
    await expect(page).toHaveURL("/workspace")
    await expect(
      page.getByRole("heading", { name: "Alice updated" }),
    ).toBeVisible()
  } finally {
    await other.close()
  }
})

test("auth forms keep native fallback submissions out of the URL", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:3300",
    javaScriptEnabled: false,
  })
  try {
    const page = await context.newPage()
    const forms = [
      ["/register", "创建账户"],
      ["/login", "登录"],
    ] as const
    for (const [route, label] of forms) {
      await page.goto(route)
      await expect(page.locator("form")).toHaveAttribute("method", "post")
      await expect(
        page.getByRole("button", { name: label, exact: true }),
      ).toBeDisabled()
    }
  } finally {
    await context.close()
  }
})
