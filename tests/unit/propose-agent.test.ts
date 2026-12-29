import { expect, test } from "bun:test"
import { createProposeAgentToolDefinition } from "../../packages/agent/src/index"
import {
  proposeAgentToolInputSchema,
  proposeAgentToolName,
  proposalAllowedToolNames,
} from "../../packages/protocol/src/index"
import {
  defaultToolRegistry,
  resolveAllowedTools,
  toolLabel,
} from "../../packages/tools/src/index"

test("propose_agent strict input schema enforces length caps and model requirement", () => {
  const base = {
    name: "周报助手",
    description: "整理每周工作周报",
    instructions: "把零散记录整理成结构化周报",
    model: "gpt-test",
  }
  expect(proposeAgentToolInputSchema.safeParse(base).success).toBe(true)
  expect(
    proposeAgentToolInputSchema.safeParse({
      name: "连接助手",
      description: "用本人连接模型",
      instructions: "直接回答",
      modelConnectionId: crypto.randomUUID(),
    }).success,
  ).toBe(true)
  // Neither model nor modelConnectionId
  const noModel: Record<string, unknown> = { ...base }
  delete noModel.model
  expect(proposeAgentToolInputSchema.safeParse(noModel).success).toBe(false)

  expect(
    proposeAgentToolInputSchema.safeParse({ ...base, name: "名".repeat(21) })
      .success,
  ).toBe(false)
  expect(
    proposeAgentToolInputSchema.safeParse({
      ...base,
      description: "简".repeat(121),
    }).success,
  ).toBe(false)
  expect(
    proposeAgentToolInputSchema.safeParse({
      ...base,
      instructions: "人".repeat(2001),
    }).success,
  ).toBe(false)
  expect(
    proposeAgentToolInputSchema.safeParse({
      ...base,
      starterPrompt: "任".repeat(501),
    }).success,
  ).toBe(false)
  expect(
    proposeAgentToolInputSchema.safeParse({ ...base, steps: 3 }).success,
  ).toBe(false)
})

test("propose_agent is harness-only: absent from default registry and default tool grant resolution", () => {
  expect(proposeAgentToolName).toBe("propose_agent")
  expect(defaultToolRegistry.has("propose_agent")).toBe(false)
  expect(defaultToolRegistry.names()).not.toContain("propose_agent")
  expect(
    resolveAllowedTools({ requested: ["propose_agent", "text_stats"] }),
  ).toEqual(["text_stats"])
  expect(proposalAllowedToolNames).toEqual(["text_stats"])
  for (const name of proposalAllowedToolNames) {
    expect(defaultToolRegistry.has(name)).toBe(true)
  }
  expect(toolLabel("propose_agent")).toBe("创建智能体提案")

  const tool = createProposeAgentToolDefinition(async () => ({
    ok: false,
    code: "PROPOSAL_INVALID_INPUT",
    message: "拒绝",
  }))
  expect(tool.name).toBe("propose_agent")
  expect(tool.label).toBe("创建智能体提案")
  expect(tool.idempotent).toBe(true)
})
