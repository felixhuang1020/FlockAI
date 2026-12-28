import { expect, test } from "bun:test"
import { buildContext, modelResolver } from "./index"

test("context uses newest contiguous rows and treats other authors' text as user content", () => {
  const rows = [
    { text: "x".repeat(500), own: false },
    { text: "new context", own: false },
    { text: "trigger", own: true },
  ]
  expect(buildContext(rows, 256)).toEqual([
    { role: "user", content: "Other conversation member: new context" },
    { role: "user", content: "trigger" },
  ])
  expect(() =>
    buildContext([{ text: "界".repeat(100), own: true }], 256),
  ).toThrow("BUDGET_EXCEEDED")
  expect(() => buildContext([], 256)).toThrow("ACCESS_REVOKED")
})

test("OpenAI and Anthropic resolve with local configuration and reject missing keys without network I/O", () => {
  const resolve = modelResolver({
    OPENAI_API_KEY: "placeholder",
    ANTHROPIC_API_KEY: "placeholder",
  })
  for (const provider of ["openai", "anthropic"] as const) {
    const selection = { provider, model: "offline-model-check" }
    const adapter = resolve(selection)
    if (typeof adapter === "string")
      throw new Error("Expected a provider model")
    expect(adapter.modelId).toBe(selection.model)
    expect(adapter.provider).toStartWith(provider)
    expect(() => modelResolver({})(selection)).toThrow("not configured")
  }
})
