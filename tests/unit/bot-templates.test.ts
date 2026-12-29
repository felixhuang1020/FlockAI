import { expect, test } from "bun:test"
import {
  botTemplates,
  botTemplateSchema,
} from "../../packages/protocol/src/agent-templates"
import {
  agentModelSelectValue,
  defaultModelSelectValue,
  modelDisplayLabel,
  modelFromSelectValue,
} from "../../apps/web/src/features/im/agent-model-label"

test("built-in Chinese bot templates pass strict schema with 1-2 skills and 3-4 quick prompts", () => {
  expect(botTemplates.length).toBe(5)
  const ids = new Set<string>()
  for (const raw of botTemplates) {
    const template = botTemplateSchema.parse(raw)
    expect(ids.has(template.id)).toBe(false)
    ids.add(template.id)
    expect(template.version).toBeGreaterThanOrEqual(1)
    expect(template.skills.length).toBeGreaterThanOrEqual(1)
    expect(template.skills.length).toBeLessThanOrEqual(2)
    expect(template.quickPrompts.length).toBeGreaterThanOrEqual(3)
    expect(template.quickPrompts.length).toBeLessThanOrEqual(4)
    for (const prompt of template.quickPrompts)
      expect(prompt.length).toBeLessThanOrEqual(60)
    const visibleCopy = [
      template.name,
      template.summary,
      template.sample,
      template.welcomeMessage,
      ...template.quickPrompts,
    ].join(" ")
    expect(visibleCopy).not.toMatch(/Agent|Actor ID/i)
  }
})

const platformModels = [
  { provider: "openai", model: "gpt-a" } as const,
  { provider: "openai", model: "gpt-b" } as const,
]
const connId = crypto.randomUUID()
const connections = [
  {
    id: connId,
    provider: "openai-compatible" as const,
    apiProtocol: "openai-chat" as const,
    label: "我的接口连接",
    baseUrl: "https://api.example.com/v1",
    hasKey: true,
    keyLast4: "1234",
    defaultModel: "deepseek-chat",
    enabled: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
]

test("model select helpers resolve connection and platform values and render Chinese labels", () => {
  expect(defaultModelSelectValue(platformModels, connections)).toBe("0")
  expect(defaultModelSelectValue([], connections)).toBe(`conn:${connId}`)
  const fromConn = modelFromSelectValue(
    `conn:${connId}`,
    platformModels,
    connections,
  )
  expect(fromConn).toEqual({
    provider: "openai-compatible",
    model: "deepseek-chat",
    modelConnectionId: connId,
    apiProtocol: "openai-chat",
  })
  expect(
    modelFromSelectValue(
      `conn:${crypto.randomUUID()}`,
      platformModels,
      connections,
    ),
  ).toBeUndefined()
  expect(modelFromSelectValue("1", platformModels, connections)).toEqual(
    platformModels[1],
  )
  expect(
    modelDisplayLabel(fromConn as NonNullable<typeof fromConn>, connections),
  ).toBe("我的接口连接 · deepseek-chat")
  const firstPlatform = platformModels[0]
  if (!firstPlatform) throw new Error("Missing first platform model")
  expect(modelDisplayLabel(firstPlatform, connections)).toBe(
    "OpenAI 官方 · gpt-a",
  )
  expect(
    modelDisplayLabel({ provider: "mock", model: "local" }, connections),
  ).toBe("本地测试模型")
  expect(
    agentModelSelectValue(
      {
        provider: "openai-compatible",
        model: "deepseek-chat",
        modelConnectionId: connId,
        apiProtocol: "openai-chat",
      },
      platformModels,
    ),
  ).toBe(`conn:${connId}`)
})
