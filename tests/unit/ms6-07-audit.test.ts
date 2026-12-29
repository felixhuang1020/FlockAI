import { expect, test } from "bun:test"
import {
  botTemplates,
  findBotTemplate,
  modelConnectionInputSchema,
  protocolAllowedForProvider,
} from "@flockai/protocol"
import { enAgentProfileCopy, enData } from "../../apps/web/src/lib/i18n/en"
import {
  modelConnectionErrorMessage,
  useLocaleStore,
} from "../../apps/web/src/lib/i18n/zh-cn"
import {
  type LocaleDictionary,
  zhCNData,
} from "../../apps/web/src/lib/i18n/zh-cn-data"

const clientFacingModelCodes = [
  "INVALID_INPUT",
  "MODEL_BASE_URL_FORBIDDEN",
  "MODEL_CONNECTION_IN_USE",
  "MODEL_CONNECTION_LIMIT",
  "MODEL_CONNECTION_NOT_FOUND",
  "MODEL_CONNECTION_UNAVAILABLE",
  "MODEL_CREDENTIALS_SECRET_MISSING",
  "MODEL_ENDPOINT_UNREACHABLE",
  "MODEL_QUOTA_EXCEEDED",
  "MODEL_SECRET_DECRYPT_FAILED",
  "MODEL_TEST_FAILED",
  "MODEL_UNSUPPORTED_PROTOCOL",
  "MODEL_KEY_INVALID",
  "MODEL_NOT_FOUND",
  "RATE_LIMITED",
]

test("all 15 client-facing model connection codes map to specific non-generic messages in zh and en", () => {
  const zhErrors = zhCNData.models.errors as Record<string, string>
  const enErrors = enData.models.errors as Record<string, string>
  const store = useLocaleStore.getState()
  try {
    store.setLocale("zh-CN")
    for (const code of clientFacingModelCodes) {
      const mapped = modelConnectionErrorMessage(code)
      expect(mapped).toBe(zhErrors[code] ?? "")
      expect(mapped).not.toBe(zhCNData.models.errorGeneric)
      expect(mapped).not.toMatch(/[A-Za-z]{2,}/)
    }
    expect(modelConnectionErrorMessage("UNKNOWN_FUTURE_CODE")).toBe(
      zhCNData.models.errorGeneric,
    )

    store.setLocale("en")
    for (const code of clientFacingModelCodes) {
      expect(modelConnectionErrorMessage(code)).toBe(enErrors[code] ?? "")
      expect(modelConnectionErrorMessage(code)).not.toBe(
        enData.models.errorGeneric,
      )
    }
  } finally {
    store.setLocale("zh-CN")
  }
})

test("apiProtocol and provider combination matrix and input schema enforce exact protocol families", () => {
  expect(protocolAllowedForProvider("anthropic", "anthropic-messages")).toBe(
    true,
  )
  expect(protocolAllowedForProvider("anthropic", "openai-chat")).toBe(false)
  expect(protocolAllowedForProvider("anthropic", "openai-responses")).toBe(
    false,
  )
  expect(protocolAllowedForProvider("openai", "openai-chat")).toBe(true)
  expect(protocolAllowedForProvider("openai", "openai-responses")).toBe(true)
  expect(protocolAllowedForProvider("openai", "anthropic-messages")).toBe(false)
  expect(protocolAllowedForProvider("openai-compatible", "openai-chat")).toBe(
    true,
  )
  expect(
    protocolAllowedForProvider("openai-compatible", "anthropic-messages"),
  ).toBe(false)

  const base = {
    label: "组合校验",
    baseUrl: "https://api.example.com/v1",
    apiKey: "sk-test-123456",
    defaultModel: "m",
  }
  expect(
    modelConnectionInputSchema.safeParse({
      ...base,
      provider: "anthropic",
      apiProtocol: "openai-chat",
    }).success,
  ).toBe(false)
  expect(
    modelConnectionInputSchema.safeParse({
      ...base,
      provider: "anthropic",
      apiProtocol: "anthropic-messages",
    }).success,
  ).toBe(true)
  expect(
    modelConnectionInputSchema.safeParse({
      ...base,
      provider: "openai",
      apiProtocol: "openai-responses",
    }).success,
  ).toBe(true)
})

test("template version and sample preview consistency and cross-template independence metadata", () => {
  const ids = new Set<string>()
  for (const tpl of botTemplates) {
    expect(Number.isInteger(tpl.version)).toBe(true)
    expect(tpl.version).toBeGreaterThanOrEqual(1)
    expect(tpl.sample.trim().length).toBeGreaterThan(20)
    expect(tpl.sample).not.toBe(tpl.instructions)
    expect(tpl.sample).not.toBe(tpl.welcomeMessage)
    expect(tpl.welcomeMessage.trim().length).toBeGreaterThan(10)
    expect(tpl.quickPrompts.length).toBeGreaterThanOrEqual(3)
    expect(tpl.quickPrompts.length).toBeLessThanOrEqual(4)
    expect(new Set(tpl.quickPrompts).size).toBe(tpl.quickPrompts.length)
    expect(ids.has(tpl.id)).toBe(false)
    ids.add(tpl.id)
    const found = findBotTemplate(tpl.id)
    expect(found?.version).toBe(tpl.version)
    expect(found?.sample).toBe(tpl.sample)
  }
  expect(findBotTemplate("does-not-exist")).toBeUndefined()
})

test("terminology consistency across locales: 智能体↔Bot, 成员 ID not raw Actor, no Markdown word", () => {
  expect(zhCNData.nav.agents).toBe("智能体")
  expect(zhCNData.message.agentTag).toBe("智能体")
  expect(zhCNData.settings.memberIdLabel).toBe("成员 ID")
  expect(enData.nav.agents).toBe("Bots")
  expect(enData.message.agentTag).toBe("Bot")
  expect(enData.settings.memberIdLabel).toBe("Member ID")
  expect(enAgentProfileCopy.about).toBe("About")

  const typedZh: LocaleDictionary = zhCNData
  expect(typedZh.agentMode.quick).toBe("快速回答")
  expect(enData.agentMode.quick).toBe("Quick answer")
})
