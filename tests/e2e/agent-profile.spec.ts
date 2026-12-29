import { expect, test } from "@playwright/test"

const origin = "http://127.0.0.1:3300"
const pngBuffer = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)

test("Agent profile drawer supports private memory CRUD, look editing, avatar upload and tool grant confirmation", async ({
  page,
}) => {
  test.setTimeout(60_000)
  page.setDefaultTimeout(12_000)

  await page.goto("/register")
  await page.getByLabel("显示名").fill("抽屉测试用户")
  await page.getByLabel("邮箱").fill(`${crypto.randomUUID()}@example.test`)
  await page
    .getByLabel("密码", { exact: true })
    .fill("Drawer E2E password 123!")
  await page.getByRole("button", { name: "创建账户" }).click()
  await expect(page).toHaveURL("/workspace")

  // Create model connection via loopback stub? Bot creation in UI requires available model:
  // server Playwright AGENT_MODELS provides mock model in test env, so Bot creation works via HTTP API.
  const botRes = await page.request.post("/api/v1/agents", {
    data: {
      name: "抽屉造型助手",
      instructions: "简洁回答用户。",
      description: "初始职责简介",
      model: { provider: "mock", model: "local" },
      textStats: false,
      skills: [
        { name: "初始技能", description: "初始说明", body: "按步骤执行" },
      ],
    },
    headers: { Origin: origin },
  })
  expect(botRes.ok()).toBe(true)
  const bot = (await botRes.json()) as { id: string; actorId: string }

  const convRes = await page.request.post("/api/v1/conversations", {
    data: { peerActorId: bot.actorId },
    headers: { Origin: origin },
  })
  expect(convRes.ok()).toBe(true)
  const conv = (await convRes.json()) as { id: string }

  await page.goto("/workspace")
  await expect(page.getByText("实时连接正常").first()).toBeVisible()
  await page
    .getByRole("button", { name: "抽屉造型助手", exact: true })
    .first()
    .click()
  await page.getByRole("button", { name: "会话详情" }).click()

  const drawer = page.getByTestId("agent-profile-drawer")
  await expect(drawer).toBeVisible()
  await expect(
    drawer.getByRole("button", { name: "简介", exact: true }),
  ).toBeVisible()
  await expect(
    drawer.getByRole("button", { name: "权限与数据", exact: true }),
  ).toBeVisible()
  await expect(
    drawer.getByRole("button", { name: "会话偏好", exact: true }),
  ).toBeVisible()
  await drawer.getByRole("button", { name: "记忆", exact: true }).click()
  await expect(drawer.getByText("暂无记忆便签")).toBeVisible()
  const enabled = drawer.getByLabel("在私聊中启用记忆")
  await expect(enabled).not.toBeChecked()
  await enabled.check()
  await expect(enabled).toBeChecked()
  await drawer.getByLabel("记忆便签内容").fill("偏好简明回答")
  await drawer.getByRole("button", { name: "添加便签" }).click()
  await expect(drawer.getByText("偏好简明回答", { exact: true })).toBeVisible()
  await drawer.getByRole("button", { name: "编辑便签" }).click()
  await drawer.getByLabel("记忆便签内容").fill("偏好详细回答")
  await drawer.getByRole("button", { name: "保存便签" }).click()
  await expect(drawer.getByText("偏好详细回答", { exact: true })).toBeVisible()
  await drawer.getByRole("button", { name: "永久删除便签" }).click()
  await drawer.getByRole("button", { name: "永久删除便签" }).click()
  await expect(drawer.getByText("暂无记忆便签")).toBeVisible()
  await drawer.getByRole("button", { name: "简介", exact: true }).click()

  // Human persona edits produce a recoverable historical version.
  const updatePersona = await page.request.patch(`/api/v1/agents/${bot.id}`, {
    headers: { Origin: origin },
    data: {
      name: "抽屉造型助手",
      instructions: "暂时使用详细回答。",
      description: "初始职责简介",
      model: { provider: "mock", model: "local" },
      textStats: false,
    },
  })
  expect(updatePersona.ok()).toBe(true)
  await drawer.getByRole("button", { name: "人设历史", exact: true }).click()
  await expect(
    drawer.getByText("暂时使用详细回答。", { exact: true }),
  ).toBeVisible()
  await drawer.getByRole("button", { name: "恢复此版本", exact: true }).click()
  await drawer.getByRole("button", { name: "恢复此版本", exact: true }).click()
  await expect
    .poll(async () => {
      const response = await page.request.get(
        `/api/v1/agents/${bot.id}/persona-history`,
      )
      return ((await response.json()) as { instructions: string }).instructions
    })
    .toBe("简洁回答用户。")
  await expect(
    drawer.getByText("简洁回答用户。", { exact: true }).first(),
  ).toBeVisible()
  await drawer.getByRole("button", { name: "简介", exact: true }).click()

  // About tab: edit shape, color, description and add skills up to max 3.
  await drawer.getByRole("button", { name: "编辑资料与造型" }).click()
  await drawer.getByRole("radio", { name: "晶体", exact: true }).check({
    force: true,
  })
  await drawer.getByRole("radio", { name: "峡湾", exact: true }).check({
    force: true,
  })
  await drawer
    .getByLabel("职责简介")
    .fill("新的职责简介：专注把会议纪要整理成行动清单。")

  for (const name of ["跟进清单", "风险提醒"]) {
    await drawer.getByLabel("技能名称").fill(name)
    await drawer.getByLabel("技能说明").fill(`${name}的简要说明`)
    await drawer.getByLabel("操作手册").fill(`${name}的三步操作手册`)
    await drawer.getByRole("button", { name: "添加技能" }).click()
  }
  await expect(drawer.getByLabel("技能名称")).toHaveCount(0)
  await drawer.getByRole("button", { name: "保存简介" }).click()
  await expect(
    drawer.getByText("资料与外观已保存。", { exact: true }),
  ).toBeVisible()

  const afterEdit = (await (
    await page.request.get(`/api/v1/agents/${bot.id}`)
  ).json()) as {
    color: string
    avatar: string
    description: string
    skills: unknown[]
  }
  expect(afterEdit.color).toBe("fjord")
  expect(afterEdit.avatar).toBe("prism")
  expect(afterEdit.description).toBe(
    "新的职责简介：专注把会议纪要整理成行动清单。",
  )
  expect(afterEdit.skills.length).toBe(3)

  // Upload custom avatar image and verify real img loads, then remove it.
  await drawer.getByRole("button", { name: "编辑资料与造型" }).click()
  await drawer.locator('input[type="file"]').setInputFiles({
    name: "bot-face.png",
    mimeType: "image/png",
    buffer: pngBuffer,
  })
  await drawer.getByRole("button", { name: "保存简介" }).click()
  await expect(
    drawer.getByText("资料与外观已保存。", { exact: true }),
  ).toBeVisible()
  await expect
    .poll(() =>
      page
        .getByRole("complementary", { name: "会话详情面板" })
        .locator("img")
        .first()
        .evaluate(
          (img) =>
            (img as HTMLImageElement).complete &&
            (img as HTMLImageElement).naturalWidth > 0,
        ),
    )
    .toBe(true)
  const afterAvatar = (await (
    await page.request.get(`/api/v1/agents/${bot.id}`)
  ).json()) as { avatarAttachmentId?: string }
  expect(afterAvatar.avatarAttachmentId).toBeTruthy()

  await drawer.getByRole("button", { name: "编辑资料与造型" }).click()
  await drawer.getByRole("button", { name: "移除自定义头像" }).click()
  await drawer.getByRole("button", { name: "保存简介" }).click()
  await expect(
    drawer.getByText("资料与外观已保存。", { exact: true }),
  ).toBeVisible()
  const afterRemove = (await (
    await page.request.get(`/api/v1/agents/${bot.id}`)
  ).json()) as { avatarAttachmentId?: string | null }
  expect(afterRemove.avatarAttachmentId ?? null).toBeNull()

  // Permissions tab: real tool grant/cancel toggle persisted without hardcoded count.
  await drawer.getByRole("button", { name: "权限与数据", exact: true }).click()
  await expect(drawer.getByText("未授权工具", { exact: true })).toBeVisible()
  await drawer.getByRole("button", { name: "确认授权文本统计" }).click()
  await expect(
    drawer.getByText("已授权文本统计", { exact: true }),
  ).toBeVisible()
  expect(
    (
      (await (await page.request.get(`/api/v1/agents/${bot.id}`)).json()) as {
        textStats: boolean
      }
    ).textStats,
  ).toBe(true)
  await drawer.getByRole("button", { name: "取消授权" }).click()
  await expect(drawer.getByText("未授权工具", { exact: true })).toBeVisible()
  expect(
    (
      (await (await page.request.get(`/api/v1/agents/${bot.id}`)).json()) as {
        textStats: boolean
      }
    ).textStats,
  ).toBe(false)
  expect(await drawer.innerText()).not.toContain("40 条")

  // Preferences tab: pin conversation persisted.
  await drawer.getByRole("button", { name: "会话偏好", exact: true }).click()
  await drawer.getByLabel("置顶").check()
  await expect
    .poll(async () => {
      const c = (await (
        await page.request.get(`/api/v1/conversations/${conv.id}`)
      ).json()) as { conversation?: { pinned?: boolean } }
      return c.conversation?.pinned ?? false
    })
    .toBe(true)
})
