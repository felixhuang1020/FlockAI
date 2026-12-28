import type { z } from "zod"

export const toolNamePattern = /^[a-z][a-z0-9_.-]{0,79}$/
export type ToolRisk = "read-only" | "side-effect"

export type ToolDefinition = {
  name: string
  label: string
  description: string
  risk: ToolRisk
  timeoutMs: number
  idempotent: boolean
  inputSchema: z.ZodType
  execute: (
    input: unknown,
    context: { signal: AbortSignal },
  ) => Promise<unknown>
}

export function defineTool<I, O>(spec: {
  name: string
  label: string
  description: string
  risk: ToolRisk
  timeoutMs: number
  idempotent: boolean
  inputSchema: z.ZodType<I>
  outputSchema: z.ZodType<O>
  execute: (input: I, context: { signal: AbortSignal }) => O | Promise<O>
}): ToolDefinition {
  return {
    name: spec.name,
    label: spec.label,
    description: spec.description,
    risk: spec.risk,
    timeoutMs: spec.timeoutMs,
    idempotent: spec.idempotent,
    inputSchema: spec.inputSchema,
    async execute(raw, context) {
      context.signal.throwIfAborted()
      const input = spec.inputSchema.parse(raw)
      const output = await spec.execute(input, context)
      context.signal.throwIfAborted()
      return spec.outputSchema.parse(output)
    },
  }
}

export type ToolRegistry = Readonly<{
  get: (name: string) => ToolDefinition | undefined
  has: (name: string) => boolean
  names: () => readonly string[]
}>

export function createToolRegistry(
  definitions: readonly ToolDefinition[],
): ToolRegistry {
  const entries = new Map<string, ToolDefinition>()
  for (const definition of definitions) {
    if (
      !toolNamePattern.test(definition.name) ||
      entries.has(definition.name)
    ) {
      throw new Error("Invalid or duplicate tool name")
    }
    if (
      !Number.isInteger(definition.timeoutMs) ||
      definition.timeoutMs < 50 ||
      definition.timeoutMs > 60_000
    ) {
      throw new Error("Tool timeout is out of bounds")
    }
    if (!definition.label.trim() || definition.label.length > 80) {
      throw new Error("Tool label must be a bounded safe summary")
    }
    entries.set(definition.name, definition)
  }
  const names = [...entries.keys()].sort()
  return {
    get: (name) => entries.get(name),
    has: (name) => entries.has(name),
    names: () => names,
  }
}
