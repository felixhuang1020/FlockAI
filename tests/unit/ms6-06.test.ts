import { expect, test } from "bun:test"
import { describeUserAgent } from "../../packages/shared/src/user-agent"
import { evaluateIncomingAlert } from "../../apps/web/src/features/im/message-alerts"
import { enAgentProfileCopy, enData } from "../../apps/web/src/lib/i18n/en"
import {
  agentProfileCopyData,
  type LocaleDictionary,
  zhCNData,
} from "../../apps/web/src/lib/i18n/zh-cn-data"
import {
  agentProfileCopy,
  modelConnectionErrorMessage,
  fill,
  useLocaleStore,
  zhCN,
} from "../../apps/web/src/lib/i18n/zh-cn"

function walkShapes(
  a: unknown,
  b: unknown,
  path: string,
  strings: [string, string, string][],
) {
  if (typeof a === "string") {
    expect(typeof b).toBe("string")
    strings.push([path, a, String(b)])
    return
  }
  if (Array.isArray(a)) {
    expect(Array.isArray(b)).toBe(true)
    expect((b as unknown[]).length).toBe(a.length)
    a.forEach((item, index) => {
      walkShapes(item, (b as unknown[])[index], `${path}[${index}]`, strings)
    })
    return
  }
  if (a && typeof a === "object") {
    expect(b && typeof b === "object").toBe(true)
    const ka = Object.keys(a).sort()
    const kb = Object.keys(b as object).sort()
    expect(kb).toEqual(ka)
    for (const key of ka)
      walkShapes(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
        path ? `${path}.${key}` : key,
        strings,
      )
    return
  }
  throw new Error(`Unexpected value type at ${path}`)
}

function placeholders(value: string): string[] {
  return (value.match(/\{(\w+)\}/g) ?? []).sort()
}

test("English pack matches Chinese dictionary keys, array lengths and placeholders", () => {
  const strings: [string, string, string][] = []
  walkShapes(zhCNData, enData, "", strings)
  walkShapes(agentProfileCopyData, enAgentProfileCopy, "ap", strings)
  expect(strings.length).toBeGreaterThan(650)
  for (const [, zh, en] of strings) {
    expect(placeholders(en)).toEqual(placeholders(zh))
    expect(en).not.toMatch(/[一-龥]/)
    expect(en.trim().length).toBeGreaterThan(0)
  }
})

test("zhCN and agentProfileCopy proxies resolve active locale dictionary at runtime", () => {
  const store = useLocaleStore.getState()
  try {
    store.setLocale("en")
    expect(zhCN.settings.tabAccount).toBe("Profile")
    expect(zhCN.settings.title).toBe("Settings")
    expect(agentProfileCopy.about).toBe("About")
    expect(fill(zhCN.typing.groupOne, { name: "Lin" })).toBe("Lin is typing…")
    expect(modelConnectionErrorMessage("MODEL_KEY_INVALID")).toBe(
      enData.models.errors.MODEL_KEY_INVALID,
    )
    const typed: LocaleDictionary = zhCN
    expect(typed.language.title).toBe("Language")

    store.setLocale("zh-CN")
    expect(zhCN.settings.tabAccount).toBe("账号资料")
    expect(agentProfileCopy.about).toBe("简介")
    expect(modelConnectionErrorMessage("MODEL_KEY_INVALID")).toContain("密钥")
  } finally {
    useLocaleStore.getState().setLocale("zh-CN")
  }
})

test("describeUserAgent classifies common desktop and mobile user agents", () => {
  expect(
    describeUserAgent(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    ),
  ).toEqual({ clientKind: "desktop", browserKey: "chrome", osKey: "mac" })
  expect(
    describeUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    ),
  ).toEqual({ clientKind: "mobile", browserKey: "safari", osKey: "ios" })
  expect(
    describeUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0",
    ),
  ).toEqual({ clientKind: "desktop", browserKey: "edge", osKey: "windows" })
})

test("evaluateIncomingAlert respects self, mute, focus, permission and preference toggles", () => {
  const base = {
    desktopEnabled: true,
    soundEnabled: true,
    permission: "granted" as const,
    senderActorId: "peer",
    viewerActorId: "me",
    conversationId: "c1",
    selectedConversationId: "c1",
    documentHidden: false,
    muted: false,
  }
  expect(evaluateIncomingAlert(base)).toEqual({ notify: false, sound: false })
  expect(
    evaluateIncomingAlert({ ...base, documentHidden: true, muted: true }),
  ).toEqual({ notify: false, sound: false })
  expect(
    evaluateIncomingAlert({
      ...base,
      documentHidden: true,
      senderActorId: "me",
    }),
  ).toEqual({ notify: false, sound: false })
  expect(evaluateIncomingAlert({ ...base, documentHidden: true })).toEqual({
    notify: true,
    sound: true,
  })
  expect(
    evaluateIncomingAlert({
      ...base,
      selectedConversationId: "other",
      permission: "denied",
    }),
  ).toEqual({ notify: false, sound: true })
  expect(
    evaluateIncomingAlert({
      ...base,
      conversationId: "c1",
      selectedConversationId: "other",
      soundEnabled: false,
      desktopEnabled: false,
    }),
  ).toEqual({ notify: false, sound: false })
})
