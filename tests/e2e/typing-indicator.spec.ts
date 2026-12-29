import { expect, type Page, test } from "@playwright/test"

const origin = "http://127.0.0.1:3300"

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page
    .getByLabel("密码", { exact: true })
    .fill("Typing E2E password 123!")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
  await expect(page.getByText("实时连接正常").first()).toBeVisible()
}

async function actorIdOf(page: Page) {
  const res = await page.request.get("/api/v1/me")
  return ((await res.json()) as { actor: { id: string } }).actor.id
}

async function openDirectWith(
  page: Page,
  targetActorId: string,
  peerName: string,
) {
  await page.getByRole("button", { name: "新建会话" }).click()
  await page.getByText("通过成员 ID 发起私聊", { exact: true }).click()
  await page.getByLabel("对方的成员 ID").fill(targetActorId)
  await page.getByRole("button", { name: "发起私聊" }).click()
  await expect(
    page.getByRole("heading", { name: peerName, exact: true }),
  ).toBeVisible()
}

async function openPrivacyViaSpa(page: Page) {
  await page.getByRole("link", { name: "设置", exact: true }).click()
  await expect(page).toHaveURL(/\/settings/)
  await page.getByRole("button", { name: "隐私", exact: true }).click()
  await expect(page.getByLabel("显示与发送正在输入状态")).toBeVisible()
}

async function openWorkspaceViaSpa(page: Page) {
  await page
    .getByRole("navigation", { name: "工作区入口" })
    .getByRole("button", { name: "会话", exact: true })
    .click()
  await expect(page).toHaveURL(/\/workspace$/)
}

test("typing indicator shows in direct/group, survives active typing, auto-expires, and respects privacy toggle", async ({
  browser,
  page,
}) => {
  test.setTimeout(100_000)
  page.setDefaultTimeout(10_000)

  const bobContext = await browser.newContext({ baseURL: origin })
  const carolContext = await browser.newContext({ baseURL: origin })
  const bob = await bobContext.newPage()
  const carol = await carolContext.newPage()
  const suffix = crypto.randomUUID().slice(0, 6)
  const aliceName = `打字艾${suffix}`
  const bobName = `群聊甲`
  const carolName = `群聊乙`
  const groupTitle = `打字群${suffix}`

  const aliceTyping = page.getByText("对方正在输入…", { exact: true })
  const bobTyping = bob.getByText("对方正在输入…", { exact: true })

  try {
    await register(bob, bobName)
    await register(carol, carolName)
    await register(page, aliceName)

    // Alice opens direct chat with Bob and sends an opener so Bob has the conversation listed.
    await openDirectWith(page, await actorIdOf(bob), "群聊甲")
    await page
      .getByRole("textbox", { name: "消息", exact: true })
      .fill("开场白")
    await page.getByRole("button", { name: "发送", exact: true }).click()

    await bob
      .getByRole("button", { name: aliceName, exact: true })
      .first()
      .click()
    await expect(
      bob.getByRole("heading", { name: aliceName, exact: true }),
    ).toBeVisible()

    const aliceInput = page.getByRole("textbox", { name: "消息", exact: true })

    // Direct typing appears for peer and NOT for self; continuous typing keeps it alive.
    await aliceInput.fill("正在输入第一字")
    await expect(bobTyping).toBeVisible()
    await expect(aliceTyping).toHaveCount(0)

    for (const chunk of ["继续输入", "保持输入", "仍在输入"]) {
      await page.waitForTimeout(700)
      await aliceInput.fill(chunk)
      await expect(bobTyping).toBeVisible()
    }

    // Stop typing -> disappears automatically within timeout window.
    await expect(bobTyping).toHaveCount(0, { timeout: 8_000 })

    // Sending message clears peer's typing immediately.
    await aliceInput.fill("准备发送这条")
    await expect(bobTyping).toBeVisible()
    await page.getByRole("button", { name: "发送", exact: true }).click()
    await expect(bobTyping).toHaveCount(0)
    await expect(
      bob
        .getByRole("list", { name: "消息时间轴" })
        .getByText("准备发送这条", { exact: true }),
    ).toBeVisible()

    // Build group with Bob + Carol via API for fast setup; Bob and Carol type -> Alice sees "{name} 等 2 人正在输入".
    for (const target of [bob, carol]) {
      await page.request.post("/api/v1/friendships", {
        data: { actorId: await actorIdOf(target) },
        headers: { Origin: origin },
      })
      const listRes = await target.request.get("/api/v1/friendships")
      const list = (await listRes.json()) as {
        items: { id: string; peer: { actorId: string }; status: string }[]
      }
      const aliceActor = await actorIdOf(page)
      const pending = list.items.find(
        (item) => item.peer.actorId === aliceActor && item.status === "pending",
      )
      if (pending)
        await target.request.patch(`/api/v1/friendships/${pending.id}`, {
          data: { status: "accepted" },
          headers: { Origin: origin },
        })
    }
    const groupRes = await page.request.post("/api/v1/conversations", {
      data: {
        type: "group",
        title: groupTitle,
        peerActorIds: [await actorIdOf(bob), await actorIdOf(carol)],
      },
      headers: { Origin: origin },
    })
    expect(groupRes.ok()).toBe(true)

    // Send one message from Alice so everyone sees group in list.
    await page.goto("/workspace")
    await page.getByRole("button", { name: groupTitle, exact: true }).click()
    await page
      .getByRole("textbox", { name: "消息", exact: true })
      .fill("群聊开场")
    await page.getByRole("button", { name: "发送", exact: true }).click()
    for (const p of [bob, carol]) {
      await p.goto("/workspace")
      await p.getByRole("button", { name: groupTitle, exact: true }).click()
    }

    const groupTypingMany = page.getByText(/ 等 2 人正在输入$/)
    await bob
      .getByRole("textbox", { name: "消息", exact: true })
      .fill("甲在输入")
    await carol
      .getByRole("textbox", { name: "消息", exact: true })
      .fill("乙在输入")
    await expect(groupTypingMany).toBeVisible()
    const labelText = (await groupTypingMany.innerText()).trim()
    expect(
      labelText === "群聊甲 等 2 人正在输入" ||
        labelText === "群聊乙 等 2 人正在输入",
    ).toBe(true)

    // Privacy toggle: Bob disables typing indicator.
    await openPrivacyViaSpa(bob)
    const toggle = bob.getByLabel("显示与发送正在输入状态")
    await expect(toggle).toBeChecked()
    await toggle.uncheck()
    await expect(toggle).not.toBeChecked()
    expect(
      await bob.evaluate(() => localStorage.getItem("flockai.typingEnabled")),
    ).toBe("false")

    await openWorkspaceViaSpa(bob)
    await bob
      .getByRole("button", { name: aliceName, exact: true })
      .first()
      .click()
    await bob
      .getByRole("textbox", { name: "消息", exact: true })
      .fill("关闭状态下的输入内容")
    await bob.waitForTimeout(900)
    await expect(aliceTyping).toHaveCount(0)

    // While disabled Bob also does not display incoming typing from Alice.
    await page
      .getByRole("button", { name: "群聊甲", exact: true })
      .first()
      .click()
    await page
      .getByRole("textbox", { name: "消息", exact: true })
      .fill("Alice 在 Bob 关闭时输入")
    await bob.waitForTimeout(900)
    await expect(bobTyping).toHaveCount(0)

    // Re-enable -> Bob's typing reaches Alice again.
    await openPrivacyViaSpa(bob)
    await toggle.check()
    await expect(toggle).toBeChecked()
    await expect
      .poll(() =>
        bob.evaluate(() => localStorage.getItem("flockai.typingEnabled")),
      )
      .toBe("true")
    await openWorkspaceViaSpa(bob)
    await bob
      .getByRole("button", { name: aliceName, exact: true })
      .first()
      .click()
    await bob
      .getByRole("textbox", { name: "消息", exact: true })
      .fill("重新开启后的输入")
    await expect(aliceTyping).toBeVisible()
  } catch (error) {
    console.error("MS6-04 typing E2E original error:", error)
    throw error
  } finally {
    await Promise.all([
      bobContext.close().catch(() => undefined),
      carolContext.close().catch(() => undefined),
    ])
  }
})
