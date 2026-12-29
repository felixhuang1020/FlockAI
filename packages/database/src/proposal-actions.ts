import {
  type AgentModel,
  type AgentProposal,
  type AgentProposalPayload,
  agentProposalPayloadSchema,
  type PlatformModelCatalogEntry,
  proposalAllowedToolNames,
} from "@flockai/protocol"
import { and, eq } from "drizzle-orm"
import { createAgentInTransaction } from "./agent-chat"
import { resolveProposalModelCandidate, toProposalDto } from "./agent-proposals"
import type { Database } from "./index"
import type { Transaction } from "./message-write"
import { agentDisplayName, agentProposals, agentRuns, agents } from "./schema"

type Reader = Database | Transaction

async function readDtoById(
  db: Reader,
  id: string,
): Promise<AgentProposal | undefined> {
  const [row] = await db
    .select({
      row: agentProposals,
      createdAgentName: agentDisplayName,
    })
    .from(agentProposals)
    .leftJoin(agents, eq(agents.id, agentProposals.createdAgentId))
    .where(eq(agentProposals.id, id))
    .limit(1)
  return row ? toProposalDto(row.row, row.createdAgentName) : undefined
}

export async function getAgentProposalDto(db: Database, id: string) {
  return readDtoById(db, id)
}

export type AcceptProposalOutcome =
  | { status: "missing" }
  | { status: "expired" }
  | { status: "closed" }
  | { status: "rejected"; code: string }
  | { status: "ok"; created: boolean; agentId: string; proposalId: string }

/**
 * Atomically accept a pending proposal owned by the user:
 * - Row lock FOR UPDATE + owner/status/24h expiry check.
 * - Re-validates tool whitelist and model candidate at accept time (preserving apiProtocol).
 * - Reuses human bot creation transaction (createAgentInTransaction: 100 cap + user row lock)
 *   with createdByAgentId set to the source primary bot id.
 * - Proposal update to accepted and new bot insertion commit or roll back together.
 * - Repeated accept on an already accepted proposal returns the original Bot without creating another.
 */
export async function acceptProposalRecord(
  db: Database,
  proposalId: string,
  ownerUserId: string,
  catalog: readonly PlatformModelCatalogEntry[],
  selectedToolNames?: readonly string[],
): Promise<AcceptProposalOutcome> {
  return db.transaction(async (tx): Promise<AcceptProposalOutcome> => {
    const [row] = await tx
      .select()
      .from(agentProposals)
      .where(eq(agentProposals.id, proposalId))
      .for("update")
    if (!row || row.ownerId !== ownerUserId) return { status: "missing" }

    if (row.status === "accepted") {
      if (row.createdAgentId)
        return {
          status: "ok",
          created: false,
          agentId: row.createdAgentId,
          proposalId: row.id,
        }
      return { status: "rejected", code: "PROPOSAL_INVALID_INPUT" }
    }
    if (row.status !== "pending") return { status: "closed" }

    if (new Date(row.expiresAt).getTime() <= Date.now()) {
      await tx
        .update(agentProposals)
        .set({ status: "expired", updatedAt: new Date() })
        .where(eq(agentProposals.id, row.id))
      return { status: "expired" }
    }

    let payload: AgentProposalPayload
    try {
      const raw: unknown = row.payload
      payload = agentProposalPayloadSchema.parse(
        typeof raw === "string" ? JSON.parse(raw) : raw,
      )
    } catch {
      return { status: "rejected", code: "PROPOSAL_INVALID_INPUT" }
    }

    const allowedToolSet = new Set<string>(proposalAllowedToolNames)
    if (payload.toolNames.some((name) => !allowedToolSet.has(name)))
      return { status: "rejected", code: "PROPOSAL_TOOL_NOT_ALLOWED" }
    // User may uncheck proposed tools on card, never add unproposed or non-whitelisted tools.
    const effectiveTools = selectedToolNames
      ? payload.toolNames.filter(
          (name) =>
            selectedToolNames.includes(name) && allowedToolSet.has(name),
        )
      : payload.toolNames

    const modelInput: {
      model: string
      modelConnectionId?: string
    } = { model: payload.model.model }
    if ("modelConnectionId" in payload.model && payload.model.modelConnectionId)
      modelInput.modelConnectionId = payload.model.modelConnectionId

    const resolvedModel: AgentModel | undefined =
      await resolveProposalModelCandidate(
        tx,
        ownerUserId,
        modelInput,
        catalog,
        "apiProtocol" in payload.model ? payload.model.apiProtocol : undefined,
      )
    if (!resolvedModel)
      return { status: "rejected", code: "PROPOSAL_MODEL_NOT_ALLOWED" }

    const [sourceRun] = await tx
      .select({ agentId: agentRuns.agentId })
      .from(agentRuns)
      .where(eq(agentRuns.id, row.sourceRunId))
      .limit(1)

    const settings = {
      name: payload.name,
      instructions: payload.instructions,
      model: resolvedModel,
      ...(payload.avatar ? { avatar: payload.avatar } : {}),
      ...(payload.color ? { color: payload.color } : {}),
      description: payload.description,
      textStats: effectiveTools.includes("text_stats"),
    }
    const created = await createAgentInTransaction(tx, ownerUserId, settings, {
      createdByAgentId: sourceRun?.agentId ?? null,
    })
    if (!created) return { status: "rejected", code: "AGENT_LIMIT" }

    await tx
      .update(agentProposals)
      .set({
        status: "accepted",
        createdAgentId: created.id,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(agentProposals.id, row.id),
          eq(agentProposals.status, "pending"),
        ),
      )

    return {
      status: "ok",
      created: true,
      agentId: created.id,
      proposalId: row.id,
    }
  })
}

export type DismissProposalOutcome =
  | { status: "missing" }
  | { status: "already-accepted" }
  | { status: "ok"; proposalId: string }

export async function dismissProposalRecord(
  db: Database,
  proposalId: string,
  ownerUserId: string,
): Promise<DismissProposalOutcome> {
  return db.transaction(async (tx): Promise<DismissProposalOutcome> => {
    const [row] = await tx
      .select()
      .from(agentProposals)
      .where(eq(agentProposals.id, proposalId))
      .for("update")
    if (!row || row.ownerId !== ownerUserId) return { status: "missing" }
    if (row.status === "accepted") return { status: "already-accepted" }
    if (row.status === "dismissed") return { status: "ok", proposalId: row.id }

    const expiredByTime = new Date(row.expiresAt).getTime() <= Date.now()
    await tx
      .update(agentProposals)
      .set({
        status:
          row.status === "expired" || expiredByTime ? "expired" : "dismissed",
        updatedAt: new Date(),
      })
      .where(eq(agentProposals.id, row.id))
    return { status: "ok", proposalId: row.id }
  })
}
