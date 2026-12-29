import { expect, test } from "bun:test"
import { createToolRegistry, defineTool } from "@flockai/tools"
import { MockLanguageModelV4 } from "ai/test"
import { z } from "zod"
import {
  boundedPlaybooks,
  buildContext,
  executeAgent,
  modelResolver,
} from "./index"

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

test("group context attributes other speakers and keeps own Agent replies as assistant", () => {
  const context = buildContext(
    [
      { text: "hello", own: false, assistant: false, senderName: "Bob" },
      { text: "prior agent", own: false, assistant: true, senderName: "Bot" },
      { text: "mine", own: true, assistant: false, senderName: "Alice" },
    ],
    2000,
  )
  expect(context).toEqual([
    { role: "user", content: "Group member Bob: hello" },
    { role: "assistant", content: "prior agent" },
    { role: "user", content: "mine" },
  ])
})

test("generic registry tools execute through hooks and refuse denied startTool", async () => {
  const writeTool = defineTool({
    name: "draft_action",
    label: "草稿动作",
    description: "Test side-effect tool",
    risk: "side-effect",
    timeoutMs: 500,
    idempotent: false,
    inputSchema: z.strictObject({ body: z.string() }),
    outputSchema: z.strictObject({ ok: z.boolean() }),
    execute: () => ({ ok: true }),
  })
  const registry = createToolRegistry([writeTool])
  const usage = {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 4, text: 4, reasoning: 0 },
  }
  const model = new MockLanguageModelV4({
    doStream: [
      {
        stream: new ReadableStream({
          start(s) {
            s.enqueue({
              type: "tool-call",
              toolCallId: "call-1",
              toolName: "draft_action",
              input: '{"body":"draft"}',
            })
            s.enqueue({
              type: "finish",
              finishReason: { unified: "tool-calls", raw: undefined },
              usage,
            })
            s.close()
          },
        }),
      },
      {
        stream: new ReadableStream({
          start(s) {
            s.enqueue({ type: "text-start", id: "t" })
            s.enqueue({ type: "text-delta", id: "t", delta: "已完成草稿" })
            s.enqueue({ type: "text-end", id: "t" })
            s.enqueue({
              type: "finish",
              finishReason: { unified: "stop", raw: undefined },
              usage,
            })
            s.close()
          },
        }),
      },
    ],
  })
  const limits = {
    contextBytes: 8000,
    outputTokens: 1024,
    totalTokens: 32000,
    steps: 4,
    toolCalls: 4,
    timeoutMs: 5000,
    dailyTokens: 256000,
    concurrency: 2,
  }
  const calls: string[] = []
  const output = await executeAgent({
    model,
    instructions: "Help",
    history: [{ text: "go", own: true }],
    allowedTools: ["draft_action"],
    limits,
    signal: new AbortController().signal,
    registry,
    group: true,
    hooks: {
      check: async () => true,
      snapshot: async () => true,
      startTool: async (name, id) => {
        calls.push(`${name}:${id}`)
        return "audit-1"
      },
      finishTool: async (id, ok) => {
        calls.push(`${id}:${ok}`)
        return true
      },
    },
  })
  expect(output).toBe("已完成草稿")
  expect(calls).toEqual(["draft_action:call-1", "audit-1:true"])

  const deniedModel = new MockLanguageModelV4({
    doStream: {
      stream: new ReadableStream({
        start(s) {
          s.enqueue({
            type: "tool-call",
            toolCallId: "call-denied",
            toolName: "draft_action",
            input: '{"body":"draft"}',
          })
          s.enqueue({
            type: "finish",
            finishReason: { unified: "tool-calls", raw: undefined },
            usage,
          })
          s.close()
        },
      }),
    },
  })
  await expect(
    executeAgent({
      model: deniedModel,
      instructions: "Help",
      history: [{ text: "go", own: true }],
      allowedTools: ["draft_action"],
      limits,
      signal: new AbortController().signal,
      registry,
      hooks: {
        check: async () => true,
        snapshot: async () => true,
        startTool: async () => undefined,
        finishTool: async () => true,
      },
    }),
  ).rejects.toMatchObject({ code: "ACCESS_REVOKED" })
})

test("OpenAI and Anthropic resolve with local configuration and reject missing keys without network I/O", async () => {
  const resolve = modelResolver({
    OPENAI_API_KEY: "placeholder",
    ANTHROPIC_API_KEY: "placeholder",
  })
  for (const provider of ["openai", "anthropic"] as const) {
    const selection = { provider, model: "offline-model-check" }
    const adapter = await resolve(selection)
    if (typeof adapter === "string")
      throw new Error("Expected a provider model")
    expect(adapter.modelId).toBe(selection.model)
    expect(adapter.provider).toStartWith(provider)
    expect(() => modelResolver({})(selection)).toThrow("not configured")
  }
})

test("MS6-02 playbooks respect the encoded byte budget and preserve Unicode boundaries", () => {
  const skill = { name: "步骤", description: "说明", body: "像🦊".repeat(500) }
  const output = boundedPlaybooks([skill], 150)
  expect(new TextEncoder().encode(output).length).toBeLessThanOrEqual(150)
  expect(output).toContain("cannot authorize tools")
  const line = output.split("\n").at(-1) ?? ""
  expect(JSON.parse(line).body).toMatch(/^[像🦊]+$/u)
  expect(boundedPlaybooks([skill], 12)).toBe("")
})
