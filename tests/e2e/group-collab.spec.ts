import { expect, type Page, test } from "@playwright/test"

const origin = "http://127.0.0.1:3300"
const pngBuffer = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)

async function register(page: Page, name: string) {
  await page.goto("/register")
  await page.getByLabel("显示名").fill(name)
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page.getByLabel("密码", { exact: true }).fill("Group collab E2E 123!")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")
  await expect(page.getByText("实时连接正常").first()).toBeVisible()
}

async function actorIdOf(page: Page) {
  const res = await page.request.get("/api/v1/me")
  return ((await res.json()) as { actor: { id: string } }).actor.id
}

test("MS6-05 group detail tabs, custom avatar, permission policies and shared media panel", async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000)
  page.setDefaultTimeout(12_000)

  const bobContext = await browser.newContext({ baseURL: origin })
  const bob = await bobContext.newPage()
  const suffix = crypto.randomUUID().slice(0, 6)
  const ownerName = `群主${suffix}`
  const bobName = `成员乙${suffix}`
  const groupTitle = `协作深化群${suffix}`

  try {
    await register(page, ownerName)
    await register(bob, bobName)

    await page.request.post("/api/v1/friendships", {
      data: { actorId: await actorIdOf(bob) },
      headers: { Origin: origin },
    })
    const friendList = (await (
      await bob.request.get("/api/v1/friendships")
    ).json()) as { items: { id: string; status: string }[] }
    const pending = friendList.items.find((i) => i.status === "pending")
    if (pending)
      await bob.request.patch(`/api/v1/friendships/${pending.id}`, {
        data: { status: "accepted" },
        headers: { Origin: origin },
      })

    const groupRes = await page.request.post("/api/v1/conversations", {
      data: {
        type: "group",
        title: groupTitle,
        peerActorIds: [await actorIdOf(bob)],
      },
      headers: { Origin: origin },
    })
    expect(groupRes.status()).toBe(201)
    const groupId = ((await groupRes.json()) as { id: string }).id

    await page.goto("/workspace")
    await expect(page.getByText("实时连接正常").first()).toBeVisible()
    await page
      .getByRole("button", { name: groupTitle, exact: true })
      .first()
      .click()
    await expect(
      page.getByRole("heading", { name: groupTitle, exact: true }),
    ).toBeVisible()

    // Send one image + one file + link text through the real composer UI.
    await page.locator('form input[type="file"]').setInputFiles([
      { name: "ms6-05-photo.png", mimeType: "image/png", buffer: pngBuffer },
      {
        name: "shared-notes.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("shared notes body\n"),
      },
    ])
    const pendingAttachments = page.getByLabel("待发送附件")
    await expect(pendingAttachments.getByText("已就绪")).toHaveCount(2)
    await page
      .getByRole("textbox", { name: "消息", exact: true })
      .fill("资料链接 https://docs.example.com/ms6-05 与共享文件")
    await page.getByRole("button", { name: "发送", exact: true }).click()
    await expect(page.getByText("已就绪")).toHaveCount(0)

    await page.getByRole("button", { name: "群信息", exact: true }).click()
    const panel = page.getByLabel("群信息面板")
    await expect(panel).toBeVisible()

    const groupTabs = panel.getByRole("group", { name: "群详情分区" })
    await expect(
      groupTabs.getByRole("button", { name: "成员" }),
    ).toHaveAttribute("aria-pressed", "true")
    await expect(panel.getByText(bobName).first()).toBeVisible()

    // Media & files tab with three sub-tabs.
    await groupTabs.getByRole("button", { name: "媒体与文件" }).click()
    const mediaTabs = panel.getByRole("group", { name: "媒体类型" })
    await expect(
      mediaTabs.getByRole("button", { name: "图片" }),
    ).toHaveAttribute("aria-pressed", "true")
    const imageButton = panel.getByRole("button", {
      name: "查看图片 ms6-05-photo.png",
    })
    await expect(imageButton).toBeVisible()

    await imageButton.click()
    await expect(page.getByRole("dialog", { name: "图片预览" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog", { name: "图片预览" })).toHaveCount(0)

    await mediaTabs.getByRole("button", { name: "文件" }).click()
    const fileLink = panel.getByRole("link", { name: /shared-notes\.txt/ })
    await expect(fileLink).toBeVisible()
    await expect(fileLink).toHaveAttribute("href", /download=1/)

    await mediaTabs.getByRole("button", { name: "链接" }).click()
    const externalLink = panel.getByRole("link", {
      name: "打开链接 docs.example.com",
    })
    await expect(externalLink).toBeVisible()
    await expect(externalLink).toHaveAttribute(
      "href",
      "https://docs.example.com/ms6-05",
    )
    await expect(externalLink).toHaveAttribute("target", "_blank")
    await expect(externalLink).toHaveAttribute("rel", /noopener/)
    await expect(panel.getByText("docs.example.com").first()).toBeVisible()

    // Settings tab: upload custom group avatar and verify list + header <img>.
    await groupTabs.getByRole("button", { name: "设置", exact: true }).click()
    await panel.getByLabel("选择群头像图片文件").setInputFiles({
      name: "group-custom-avatar.png",
      mimeType: "image/png",
      buffer: pngBuffer,
    })
    await expect(panel.getByText("群头像已更新。")).toBeVisible()
    await expect(panel.locator("img").first()).toBeVisible()
    await expect(
      page
        .getByRole("button", { name: groupTitle, exact: true })
        .first()
        .locator("img"),
    ).toBeVisible()

    // Permission policies: only owner/admin see and change radios.
    const invitePolicyGroup = panel.getByRole("group", {
      name: "谁可邀请成员",
    })
    const editPolicyGroup = panel.getByRole("group", {
      name: "谁可改群资料",
    })
    await editPolicyGroup
      .getByRole("radio", { name: "所有成员", exact: true })
      .check()
    await expect(panel.getByText("群权限已更新。")).toBeVisible()
    await invitePolicyGroup
      .getByRole("radio", { name: "所有成员", exact: true })
      .check()
    await expect(panel.getByText("群权限已更新。")).toBeVisible()

    // Bob (regular member) now sees group info controls but not permission radios.
    await bob.goto("/workspace")
    await expect(bob.getByText("实时连接正常").first()).toBeVisible()
    await bob
      .getByRole("button", { name: groupTitle, exact: true })
      .first()
      .click()
    await bob.getByRole("button", { name: "群信息", exact: true }).click()
    const bobPanel = bob.getByLabel("群信息面板")
    await bobPanel
      .getByRole("group", { name: "群详情分区" })
      .getByRole("button", { name: "设置", exact: true })
      .click()
    await expect(
      bobPanel.getByRole("button", { name: "上传群头像", exact: true }),
    ).toBeVisible()
    await expect(bobPanel.getByRole("radio")).toHaveCount(0)

    await bobPanel.getByLabel("群公告内容").fill("成员补充的公告")
    await bobPanel.getByRole("button", { name: "保存群资料" }).click()
    await expect(bobPanel.getByText("群资料已更新。")).toBeVisible()

    await expect
      .poll(async () => {
        const res = await page.request.get(`/api/v1/conversations/${groupId}`)
        return (
          (await res.json()) as {
            conversation: { announcement?: string | null }
          }
        ).conversation.announcement
      })
      .toBe("成员补充的公告")

    // Owner switches editInfoPolicy back to admins and resets custom avatar.
    await editPolicyGroup
      .getByRole("radio", { name: "仅群主和管理员", exact: true })
      .check()
    await expect(panel.getByText("群权限已更新。")).toBeVisible()
    await panel.getByRole("button", { name: "恢复默认头像" }).click()
    await expect
      .poll(async () => {
        const res = await page.request.get(`/api/v1/conversations/${groupId}`)
        return (
          (await res.json()) as {
            conversation: { avatarAttachmentId?: string | null }
          }
        ).conversation.avatarAttachmentId
      })
      .toBeNull()
  } finally {
    await bobContext.close().catch(() => undefined)
  }
})
