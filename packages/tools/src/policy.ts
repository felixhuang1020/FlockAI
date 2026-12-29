import { z } from "zod"
import {
  createToolRegistry,
  type ToolDefinition,
  type ToolRegistry,
} from "./registry"
import { textStatsTool } from "./text-stats"

export const defaultToolRegistry: ToolRegistry = createToolRegistry([
  textStatsTool,
])

// Only registry-allowlisted tools granted to the Agent, with explicit per-run
// confirmation for side-effecting tools, may be exposed to the model.
export function resolveAllowedTools({
  requested,
  confirmedTools = [],
  registry = defaultToolRegistry,
}: {
  requested: readonly string[]
  confirmedTools?: readonly string[]
  registry?: ToolRegistry
}): string[] {
  const confirmed = new Set(confirmedTools)
  const allowed = new Set<string>()
  for (const name of requested) {
    const definition = registry.get(name)
    if (!definition) continue
    if (definition.risk === "side-effect" && !confirmed.has(name)) continue
    allowed.add(name)
  }
  return [...allowed].sort()
}

export function canExecuteTool({
  name,
  allowedTools,
  confirmedTools = [],
  registry = defaultToolRegistry,
}: {
  name: string
  allowedTools: readonly string[]
  confirmedTools?: readonly string[]
  registry?: ToolRegistry
}): boolean {
  return resolveAllowedTools({
    requested: allowedTools,
    confirmedTools,
    registry,
  }).includes(name)
}

export function sanitizeConfirmedTools(
  requested: readonly string[] = [],
  registry: ToolRegistry = defaultToolRegistry,
): string[] {
  return [
    ...new Set(
      requested.filter((name) => {
        const definition = registry.get(name)
        return definition?.risk === "side-effect"
      }),
    ),
  ].sort()
}

export function toolLabel(
  name: string,
  registry: ToolRegistry = defaultToolRegistry,
): string {
  if (name === "propose_agent") return "创建智能体提案"
  if (name === "propose_bot_change") return "智能体变更提案"
  return (
    registry.get(name)?.label ??
    (name.startsWith("mcp__") ? "MCP 工具" : "受控工具")
  )
}

const mcpServerPattern = /^[a-z][a-z0-9-]{0,24}$/
const mcpBareToolPattern = /^[a-z][a-z0-9_-]{0,39}$/

export const mcpAllowlistSchema = z
  .array(
    z.strictObject({
      server: z.string().regex(mcpServerPattern),
      tools: z.array(z.string().regex(mcpBareToolPattern)).max(64),
      allowSideEffects: z.boolean().default(false),
    }),
  )
  .max(32)
  .refine(
    (entries) =>
      new Set(entries.map(({ server }) => server)).size === entries.length,
    "Duplicate MCP server allowlist entries",
  )

export type McpToolCandidate = {
  server: string
  tool: string
  definition: ToolDefinition
}

// MCP servers are never discovered by the model. A candidate is admitted only
// when both its server and bare tool name appear in the administrator allowlist.
// Transport connections to external servers stay disabled unless separately
// configured; an empty allowlist always admits nothing.
export function admitMcpTools(
  candidates: readonly McpToolCandidate[],
  rawAllowlist: unknown = [],
): ToolDefinition[] {
  const allowlist = mcpAllowlistSchema.parse(rawAllowlist)
  const admitted = new Map<string, ToolDefinition>()
  for (const candidate of candidates) {
    if (
      !mcpServerPattern.test(candidate.server) ||
      !mcpBareToolPattern.test(candidate.tool)
    )
      continue
    const entry = allowlist.find((item) => item.server === candidate.server)
    if (!entry?.tools.includes(candidate.tool)) continue
    const risk = candidate.definition.risk
    if (risk === "side-effect" && !entry.allowSideEffects) continue
    const name = `mcp__${candidate.server}__${candidate.tool}`
    if (!/^[a-z][a-z0-9_.-]{0,79}$/.test(name) || admitted.has(name)) continue
    const inner = candidate.definition
    admitted.set(name, {
      name,
      label: risk === "side-effect" ? "MCP 写入工具" : "MCP 只读工具",
      description: inner.description.slice(0, 500),
      risk,
      timeoutMs: Math.min(Math.max(Math.trunc(inner.timeoutMs), 100), 15_000),
      idempotent: risk === "read-only" ? inner.idempotent : false,
      inputSchema: inner.inputSchema,
      execute: (input, context) => inner.execute(input, context),
    })
  }
  return [...admitted.values()].sort((a, b) => a.name.localeCompare(b.name))
}
