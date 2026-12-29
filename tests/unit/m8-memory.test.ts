import { expect, test } from "bun:test"
import {
  boundedMemory,
  buildSystemPrompt,
  createBotChangeToolDefinition,
} from "@flockai/agent"
import {
  agentMemoryInputSchema,
  agentMemorySettingsSchema,
  botChangeInputSchema,
} from "@flockai/protocol"

test("memory and change schemas reject empty, oversized and privileged inputs", () => {
  expect(botChangeInputSchema.toJSONSchema().type).toBe("object")
  expect(agentMemoryInputSchema.parse({ text: "  preference  " }).text).toBe(
    "preference",
  )
  expect(agentMemoryInputSchema.safeParse({ text: " " }).success).toBe(false)
  expect(
    agentMemoryInputSchema.safeParse({ text: "x".repeat(501) }).success,
  ).toBe(false)
  expect(
    agentMemorySettingsSchema.safeParse({ enabled: true, ownerId: "other" })
      .success,
  ).toBe(false)
  expect(
    botChangeInputSchema.safeParse({
      kind: "persona",
      text: "new",
      agentId: crypto.randomUUID(),
    }).success,
  ).toBe(false)
  expect(
    botChangeInputSchema.safeParse({ kind: "persona", text: "x".repeat(4001) })
      .success,
  ).toBe(false)
  expect(
    botChangeInputSchema.safeParse({ kind: "memory", text: "x".repeat(501) })
      .success,
  ).toBe(false)
  expect(
    botChangeInputSchema.safeParse({ kind: "permission", text: "shell" })
      .success,
  ).toBe(false)
})

test("memory is byte bounded, serialized as data and excluded even if passed to a group prompt", () => {
  const secret = '私聊偏好 "引号"'
  const result = boundedMemory(["界".repeat(500), secret], 200)
  expect(new TextEncoder().encode(result).length).toBeLessThanOrEqual(200)
  expect(result).toContain(JSON.stringify(secret))
  expect(result).not.toContain("界")
  expect(boundedMemory([secret], 10)).toBe("")
  expect(
    buildSystemPrompt({ instructions: "bot", memoryInstructions: result }),
  ).toContain(JSON.stringify(secret))
  expect(
    buildSystemPrompt({
      instructions: "bot",
      group: true,
      memoryInstructions: result,
    }),
  ).not.toContain(JSON.stringify(secret))
})

test("change tool validates before invoking its proposal-only executor", async () => {
  let calls = 0
  const proposalId = crypto.randomUUID()
  const tool = createBotChangeToolDefinition(async () => {
    calls++
    return { ok: true, proposalId }
  })
  const context = { signal: new AbortController().signal }
  await expect(
    tool.execute(
      { kind: "memory", text: " preference ", ownerId: "spoof" },
      context,
    ),
  ).rejects.toThrow()
  expect(calls).toBe(0)
  expect(
    await tool.execute({ kind: "persona", text: "new persona" }, context),
  ).toEqual({ ok: true, proposalId })
  expect(calls).toBe(1)
})
