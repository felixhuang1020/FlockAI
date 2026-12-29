import { expect, test } from "bun:test"
import { buildProtocolModel } from "../../packages/agent/src/model-factory"
import {
  agentModelSchema,
  modelConnectionInputSchema,
} from "../../packages/protocol/src/index"
import {
  assertBaseUrlStaticRules,
  decryptSecret,
  encryptSecret,
  SecretBoxError,
  validateModelBaseUrl,
} from "../../packages/shared/src/server-security"

const master = "unit-test-master-secret-32-bytes-long!!"

test("AES-256-GCM secret box roundtrips with random IV and rejects wrong key or tampering", () => {
  const secret = "sk-synthetic-key-1234567890abcd"
  const first = encryptSecret(secret, master)
  const second = encryptSecret(secret, master)
  expect(first.iv).not.toBe(second.iv)
  expect(first.ciphertext).not.toBe(second.ciphertext)
  expect(first.ciphertext).not.toContain(secret)
  expect(first.last4).toBe("abcd")
  expect(decryptSecret(first, master)).toBe(secret)

  let wrongKeyError: unknown
  try {
    decryptSecret(first, "wrong-master-secret-32-bytes-xxxxxxx")
  } catch (error) {
    wrongKeyError = error
  }
  expect(wrongKeyError).toBeInstanceOf(SecretBoxError)
  expect(JSON.stringify(wrongKeyError)).not.toContain(secret)

  const tampered = {
    ...first,
    ciphertext: Buffer.from("tampered-bytes").toString("base64"),
  }
  expect(() => decryptSecret(tampered, master)).toThrow()

  let missingError: unknown
  try {
    encryptSecret(secret, "")
  } catch (error) {
    missingError = error
  }
  expect(missingError).toMatchObject({
    code: "MODEL_CREDENTIALS_SECRET_MISSING",
  })
})

test("base URL guard blocks insecure and metadata addresses unless explicit private flag allows local HTTP", async () => {
  expect(() =>
    assertBaseUrlStaticRules("http://example.com/v1", false),
  ).toThrow()
  expect(() =>
    assertBaseUrlStaticRules("https://user:pass@example.com/v1", false),
  ).toThrow()
  expect(() =>
    assertBaseUrlStaticRules("https://example.com/v1?x=1", false),
  ).toThrow()
  expect(assertBaseUrlStaticRules("https://example.com/v1/", false)).toBe(
    "https://example.com/v1",
  )

  await expect(
    validateModelBaseUrl("https://169.254.169.254/latest", {
      allowPrivate: true,
    }),
  ).rejects.toMatchObject({ code: "MODEL_BASE_URL_FORBIDDEN" })
  await expect(
    validateModelBaseUrl("http://127.0.0.1:11434/v1", {
      allowPrivate: false,
    }),
  ).rejects.toMatchObject({ code: "MODEL_BASE_URL_FORBIDDEN" })
  expect(
    await validateModelBaseUrl("http://127.0.0.1:11434/v1/", {
      allowPrivate: true,
    }),
  ).toBe("http://127.0.0.1:11434/v1")
})

test("protocol and provider combinations are validated for both connections and agent model snapshots", () => {
  const base = {
    label: "测试连接",
    baseUrl: "https://api.example.com/v1",
    apiKey: "sk-test-1234",
    defaultModel: "vendor/model:tag",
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
      provider: "openai-compatible",
      apiProtocol: "openai-chat",
    }).success,
  ).toBe(true)
  expect(
    agentModelSchema.safeParse({
      provider: "anthropic",
      model: "claude-test",
      modelConnectionId: crypto.randomUUID(),
      apiProtocol: "openai-responses",
    }).success,
  ).toBe(false)
  expect(
    agentModelSchema.parse({
      provider: "openai",
      model: "gpt-test",
    }),
  ).toEqual({ provider: "openai", model: "gpt-test" })
})

test("buildProtocolModel maps three apiProtocol values to distinct protocol model identifiers without network I/O", () => {
  const common = {
    model: "model-x",
    apiKey: "key-x",
    baseURL: "https://example.com/v1",
  }
  const responses = buildProtocolModel({
    ...common,
    provider: "openai",
    apiProtocol: "openai-responses",
  })
  const chat = buildProtocolModel({
    ...common,
    provider: "openai-compatible",
    apiProtocol: "openai-chat",
  })
  const messages = buildProtocolModel({
    ...common,
    provider: "anthropic",
    apiProtocol: "anthropic-messages",
  })
  expect(responses.modelId).toBe("model-x")
  expect(chat.modelId).toBe("model-x")
  expect(messages.modelId).toBe("model-x")
  expect(String(responses.provider)).toContain("openai")
  expect(String(chat.provider)).toContain("openai")
  expect(String(messages.provider)).toContain("anthropic")
  expect(() =>
    buildProtocolModel({
      ...common,
      provider: "anthropic",
      apiProtocol: "openai-chat",
    }),
  ).toThrow()
})

test("browser-facing shared root barrel never pulls server-only Node modules into client graph", async () => {
  const { readFileSync } = await import("node:fs")
  const { join } = await import("node:path")
  const rootBarrel = readFileSync(
    join(import.meta.dir, "../../packages/shared/src/index.ts"),
    "utf8",
  )
  expect(rootBarrel).not.toMatch(
    /node:|base-url-guard|secret-box|server-security/,
  )
})
