import { createHash } from "node:crypto"
import {
  type AgentModel,
  type AgentProposalPayload,
  agentModelSchema,
  agentProposalPayloadSchema,
  agentProposalSchema,
  findBotTemplate,
  type PlatformModelCatalogEntry,
  type ProposeAgentToolOutput,
  proposeAgentToolInputSchema,
  proposalAllowedToolNames,
} from "@flockai/protocol"
import { and, eq, sql } from "drizzle-orm"
import type { ApiProtocol, AgentProposal } from "@flockai/protocol"
import { readAgentConfiguration } from "./agent-configuration"
import { leastUsedAppearance } from "./agent-appearance"
import type { Database } from "./index"
import type { Transaction } from "./message-write"
import {
  actors,
  agentProposals,
  agents,
  agentRuns,
  conversations,
  modelConnections,
} from "./schema"

type Reader = Database | Transaction

function forbidden(message: string): ProposeAgentToolOutput {
  return { ok: false, code: "PROPOSAL_FORBIDDEN", message }
}

function rejected(code: string, message: string): ProposeAgentToolOutput {
  return { ok: false, code, message: message.slice(0, 380) }
}

/**
 * Hard gate for propose_agent: the bot must be enabled and is_primary=true,
 * conversation must be its canonical direct pair with its owner's human actor,
 * and the triggering human actor must be that owner.
 */
export async function checkPrimaryOwnerDirectAccess(
  db: Reader,
  input: { agentId: string; actorId: string; conversationId: string },
): Promise<{ eligible: boolean; ownerUserId?: string }> {
  const [bot] = await db
    .select({ ownerUserId: agents.ownerId })
    .from(agents)
    .where(
      and(
        eq(agents.id, input.agentId),
        eq(agents.isPrimary, true),
        eq(agents.enabled, true),
      ),
    )
    .limit(1)
  if (!bot) return { eligible: false }

  const [ownerActor, agentActor, conv] = await Promise.all([
    db
      .select({ id: actors.id })
      .from(actors)
      .where(and(eq(actors.userId, bot.ownerUserId), eq(actors.type, "human")))
      .limit(1),
    db
      .select({ id: actors.id })
      .from(actors)
      .where(eq(actors.agentId, input.agentId))
      .limit(1),
    db
      .select({
        type: conversations.type,
        low: conversations.participantLowId,
        high: conversations.participantHighId,
      })
      .from(conversations)
      .where(eq(conversations.id, input.conversationId))
      .limit(1),
  ])
  const ownerActorId = ownerActor[0]?.id
  const agentActorId = agentActor[0]?.id
  const c = conv[0]
  if (!ownerActorId || !agentActorId || !c) return { eligible: false }

  const [low, high] = [ownerActorId, agentActorId].sort()
  const pairMatch = c.type === "direct" && c.low === low && c.high === high
  if (!pairMatch || input.actorId !== ownerActorId) return { eligible: false }
  return { eligible: true, ownerUserId: bot.ownerUserId }
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0),
  )
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`
}

const modelIdPattern = /^[\w.:/-]{1,120}$/

function connectionModel(
  row: {
    id: string
    provider: "openai" | "anthropic" | "openai-compatible"
    apiProtocol: "openai-responses" | "openai-chat" | "anthropic-messages"
  },
  modelName: string,
  preferredProtocol?: ApiProtocol,
): AgentModel | undefined {
  const proto =
    preferredProtocol &&
    ((row.provider === "anthropic" &&
      preferredProtocol === "anthropic-messages") ||
      (row.provider !== "anthropic" &&
        (preferredProtocol === "openai-chat" ||
          preferredProtocol === "openai-responses")))
      ? preferredProtocol
      : row.apiProtocol
  const parsed = agentModelSchema.safeParse({
    provider: row.provider,
    model: modelName,
    modelConnectionId: row.id,
    apiProtocol: proto,
  })
  return parsed.success ? parsed.data : undefined
}

/**
 * Shared model candidate validation for creation proposals and accept-time re-check.
 */
export async function resolveProposalModelCandidate(
  tx: Transaction,
  ownerUserId: string,
  input: { model?: string; modelConnectionId?: string },
  catalog: readonly PlatformModelCatalogEntry[],
  preferredApiProtocol?: ApiProtocol,
): Promise<AgentModel | undefined> {
  if (input.modelConnectionId) {
    const [conn] = await tx
      .select({
        id: modelConnections.id,
        provider: modelConnections.provider,
        apiProtocol: modelConnections.apiProtocol,
        defaultModel: modelConnections.defaultModel,
      })
      .from(modelConnections)
      .where(
        and(
          eq(modelConnections.id, input.modelConnectionId),
          eq(modelConnections.ownerId, ownerUserId),
          eq(modelConnections.enabled, true),
        ),
      )
      .limit(1)
    const name = input.model ?? conn?.defaultModel
    if (!conn || !name || !modelIdPattern.test(name)) return undefined
    return connectionModel(conn, name, preferredApiProtocol)
  }
  if (!input.model) return undefined
  const catalogMatch = catalog.find((entry) => entry.model === input.model)
  if (catalogMatch) {
    const candidate = {
      provider: catalogMatch.provider,
      model: catalogMatch.model,
      ...("apiProtocol" in catalogMatch && catalogMatch.apiProtocol
        ? { apiProtocol: preferredApiProtocol ?? catalogMatch.apiProtocol }
        : preferredApiProtocol
          ? { apiProtocol: preferredApiProtocol }
          : {}),
    }
    const checked = agentModelSchema.safeParse(candidate)
    return checked.success ? checked.data : undefined
  }
  const [conn] = await tx
    .select({
      id: modelConnections.id,
      provider: modelConnections.provider,
      apiProtocol: modelConnections.apiProtocol,
    })
    .from(modelConnections)
    .where(
      and(
        eq(modelConnections.ownerId, ownerUserId),
        eq(modelConnections.enabled, true),
        eq(modelConnections.defaultModel, input.model),
      ),
    )
    .orderBy(sql`${modelConnections.createdAt} asc`)
    .limit(1)
  return conn
    ? connectionModel(conn, input.model, preferredApiProtocol)
    : undefined
}

export function toProposalDto(
  row: typeof agentProposals.$inferSelect,
  createdAgentName?: string | null,
): AgentProposal {
  const rawPayload: unknown = row.payload
  const parsedPayload = agentProposalPayloadSchema.parse(
    typeof rawPayload === "string" ? JSON.parse(rawPayload) : rawPayload,
  )
  const expiredByTime =
    row.status === "pending" && new Date(row.expiresAt).getTime() <= Date.now()
  return agentProposalSchema.parse({
    id: row.id,
    ownerId: row.ownerId,
    sourceRunId: row.sourceRunId,
    sourceMessageId: row.sourceMessageId,
    payload: parsedPayload,
    status: expiredByTime ? "expired" : row.status,
    createdAgentId: row.createdAgentId,
    ...(createdAgentName !== undefined
      ? { createdAgentName: createdAgentName ?? null }
      : {}),
    expiresAt: new Date(row.expiresAt).toISOString(),
    createdAt: new Date(row.createdAt).toISOString(),
  })
}

/**
 * Execute propose_agent inside a transaction. Re-verifies primary owner-direct
 * eligibility, tool whitelist, template id and model availability, and ONLY
 * writes agent_proposals rows (never agents/actors/agent_tool_permissions, never new runs).
 */
export async function resolveAndCreateProposal(
  db: Database,
  params: {
    runId: string
    input: unknown
    catalog: readonly PlatformModelCatalogEntry[]
  },
): Promise<ProposeAgentToolOutput> {
  return db.transaction(async (tx) => {
    const [run] = await tx
      .select({
        agentId: agentRuns.agentId,
        actorId: agentRuns.actorId,
        conversationId: agentRuns.conversationId,
        triggerMessageId: agentRuns.triggerMessageId,
        configuration: agentRuns.configuration,
      })
      .from(agentRuns)
      .where(eq(agentRuns.id, params.runId))
      .limit(1)
    if (!run) return forbidden("提案来源执行记录不存在，未创建任何提案。")

    const runMode = readAgentConfiguration(run.configuration).runMode
    const gate = await checkPrimaryOwnerDirectAccess(tx, run)
    if (!gate.eligible || runMode === "quick" || !gate.ownerUserId)
      return forbidden(
        "创建智能体提案仅在主智能体与拥有者本人的一对一私聊中可用。",
      )

    const parsed = proposeAgentToolInputSchema.safeParse(params.input)
    if (!parsed.success)
      return rejected(
        "PROPOSAL_INVALID_INPUT",
        "提案参数超出长度或格式限制（名称≤20字、简介≤120字、人设≤2000字、首条建议≤500字，且需提供模型）。",
      )
    const input = parsed.data

    const allowedToolSet = new Set<string>(proposalAllowedToolNames)
    const toolNames = [...new Set(input.toolNames ?? [])].sort()
    if (toolNames.some((name) => !allowedToolSet.has(name)))
      return rejected(
        "PROPOSAL_TOOL_NOT_ALLOWED",
        "提案包含白名单外的工具名称，初期仅允许申请只读「文本统计」工具。",
      )

    if (input.templateId && !findBotTemplate(input.templateId))
      return rejected(
        "PROPOSAL_TEMPLATE_NOT_FOUND",
        "指定的内置模板不存在，请改用内置模板标识或留空。",
      )

    const resolvedModel = await resolveProposalModelCandidate(
      tx,
      gate.ownerUserId,
      {
        ...(input.model ? { model: input.model } : {}),
        ...(input.modelConnectionId
          ? { modelConnectionId: input.modelConnectionId }
          : {}),
      },
      params.catalog,
    )

    if (!resolvedModel)
      return rejected(
        "PROPOSAL_MODEL_NOT_ALLOWED",
        "提案指定的模型不在平台已配置目录或本人已启用的模型连接中，请更换可用模型。",
      )

    const appearance = await leastUsedAppearance(tx, gate.ownerUserId)
    const payload: AgentProposalPayload = agentProposalPayloadSchema.parse({
      name: input.name,
      description: input.description,
      instructions: input.instructions,
      model: resolvedModel,
      ...(input.templateId ? { templateId: input.templateId } : {}),
      avatar: appearance.avatar,
      color: appearance.color,
      toolNames,
      starterPrompt: input.starterPrompt ?? "",
    })

    const proposalHash = createHash("sha256")
      .update(canonicalJson(payload))
      .digest("hex")
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)

    const [inserted] = await tx
      .insert(agentProposals)
      .values({
        ownerId: gate.ownerUserId,
        sourceRunId: params.runId,
        sourceMessageId: run.triggerMessageId,
        payload,
        status: "pending",
        proposalHash,
        expiresAt,
      })
      .onConflictDoNothing({
        target: [agentProposals.sourceRunId, agentProposals.proposalHash],
      })
      .returning({
        id: agentProposals.id,
        status: agentProposals.status,
        expiresAt: agentProposals.expiresAt,
      })

    if (inserted) {
      return {
        ok: true,
        proposalId: inserted.id,
        status: inserted.status,
        expiresAt: inserted.expiresAt.toISOString(),
      }
    }

    const [existing] = await tx
      .select({
        id: agentProposals.id,
        status: agentProposals.status,
        expiresAt: agentProposals.expiresAt,
      })
      .from(agentProposals)
      .where(
        and(
          eq(agentProposals.sourceRunId, params.runId),
          eq(agentProposals.proposalHash, proposalHash),
        ),
      )
      .limit(1)
    if (!existing) throw new Error("Idempotent proposal lookup failed")
    return {
      ok: true,
      proposalId: existing.id,
      status: existing.status,
      expiresAt: existing.expiresAt.toISOString(),
    }
  })
}
