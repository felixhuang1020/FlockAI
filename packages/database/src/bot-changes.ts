import { createHash } from "node:crypto"
import {
  agentMemoryLimit,
  type BotChangeOutput,
  botChangeInputSchema,
  botChangeListSchema,
  personaHistorySchema,
  proposeBotChangeToolName,
} from "@flockai/protocol"
import { and, desc, eq, gt, inArray, lte, or, sql } from "drizzle-orm"
import { readAgentConfiguration } from "./agent-configuration"
import { ownerDirectBotAccess } from "./agent-memory"
import type { Database } from "./index"
import type { Transaction } from "./message-write"
import {
  agentMemoryNotes,
  agentRuns,
  agents,
  botChangeProposals,
  personaVersions,
} from "./schema"

const hash = (value: string) => createHash("sha256").update(value).digest("hex")
const limit = 32

export async function recordPersonaVersion(
  tx: Transaction,
  agentId: string,
  instructions: string,
  source: "manual" | "proposal" | "rollback",
) {
  await tx.insert(personaVersions).values({ agentId, instructions, source })
  const overflow = await tx
    .select({ id: personaVersions.id })
    .from(personaVersions)
    .where(eq(personaVersions.agentId, agentId))
    .orderBy(desc(personaVersions.createdAt), desc(personaVersions.id))
    .offset(50)
    .limit(100)
  if (overflow.length)
    await tx.delete(personaVersions).where(
      inArray(
        personaVersions.id,
        overflow.map((row) => row.id),
      ),
    )
}

async function lockBot(tx: Transaction, ownerId: string, agentId: string) {
  return (
    await tx
      .select()
      .from(agents)
      .where(and(eq(agents.ownerId, ownerId), eq(agents.id, agentId)))
      .for("update")
  )[0]
}

// Redact expired draft content; keep only the hash/idempotency tombstone.
async function expire(tx: Transaction, agentId: string) {
  await tx
    .update(botChangeProposals)
    .set({ text: null, status: "dismissed" })
    .where(
      and(
        eq(botChangeProposals.agentId, agentId),
        eq(botChangeProposals.status, "pending"),
        or(
          lte(botChangeProposals.expiresAt, sql`now()`),
          inArray(
            botChangeProposals.runId,
            tx
              .select({ id: agentRuns.id })
              .from(agentRuns)
              .where(inArray(agentRuns.state, ["failed", "cancelled"])),
          ),
        ),
      ),
    )
}

export async function proposeBotChange(
  db: Database,
  runId: string,
  leaseId: string,
  raw: unknown,
): Promise<BotChangeOutput> {
  const parsed = botChangeInputSchema.safeParse(raw)
  if (!parsed.success)
    return { ok: false, message: "Invalid proposal content." }
  const input = parsed.data
  return db.transaction(async (tx) => {
    const [run] = await tx
      .select()
      .from(agentRuns)
      .where(
        and(
          eq(agentRuns.id, runId),
          eq(agentRuns.leaseId, leaseId),
          gt(agentRuns.leaseUntil, sql`clock_timestamp()`),
        ),
      )
      .for("update")
    if (
      run?.state !== "running" ||
      !run.allowedTools.includes(proposeBotChangeToolName) ||
      readAgentConfiguration(run.configuration).runMode === "quick"
    )
      return { ok: false, message: "Proposal unavailable." }
    const gate = await ownerDirectBotAccess(tx, run)
    if (!gate)
      return {
        ok: false,
        message: "Only available in the owner's private chat.",
      }
    const bot = await lockBot(tx, gate.ownerId, run.agentId)
    if (!bot?.enabled || (input.kind === "memory" && !bot.memoryEnabled))
      return { ok: false, message: "Feature not enabled." }
    const baseHash = hash(
      readAgentConfiguration(run.configuration).instructions,
    )
    if (
      input.kind === "persona" &&
      baseHash !== hash(readAgentConfiguration(bot.configuration).instructions)
    )
      return {
        ok: false,
        message: "Persona has changed. Start a new conversation turn.",
      }
    const proposalHash = hash(JSON.stringify(input))
    await expire(tx, bot.id)
    const [existing] = await tx
      .select({ id: botChangeProposals.id })
      .from(botChangeProposals)
      .where(
        and(
          eq(botChangeProposals.runId, runId),
          eq(botChangeProposals.proposalHash, proposalHash),
        ),
      )
      .limit(1)
    if (existing) return { ok: true, proposalId: existing.id }
    const pending = await tx
      .select({ id: botChangeProposals.id })
      .from(botChangeProposals)
      .where(
        and(
          eq(botChangeProposals.agentId, bot.id),
          eq(botChangeProposals.status, "pending"),
        ),
      )
      .limit(limit)
    if (pending.length >= limit)
      return { ok: false, message: "Too many pending proposals." }
    const [row] = await tx
      .insert(botChangeProposals)
      .values({
        agentId: bot.id,
        runId,
        kind: input.kind,
        text: input.text,
        baseHash,
        proposalHash,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      })
      .returning({ id: botChangeProposals.id })
    if (!row) throw new Error("Proposal missing")
    return { ok: true, proposalId: row.id }
  })
}

export function createBotChangeStore(db: Database) {
  return {
    async list(ownerId: string, agentId: string) {
      return db.transaction(async (tx) => {
        if (!(await lockBot(tx, ownerId, agentId))) return undefined
        await expire(tx, agentId)
        const rows = await tx
          .select({ proposal: botChangeProposals })
          .from(botChangeProposals)
          .innerJoin(agentRuns, eq(agentRuns.id, botChangeProposals.runId))
          .where(
            and(
              eq(botChangeProposals.agentId, agentId),
              eq(botChangeProposals.status, "pending"),
              eq(agentRuns.state, "completed"),
              gt(botChangeProposals.expiresAt, sql`now()`),
            ),
          )
          .orderBy(desc(botChangeProposals.createdAt))
          .limit(limit)
        return botChangeListSchema.parse({
          items: rows.map(({ proposal }) => ({
            ...proposal,
            createdAt: proposal.createdAt.toISOString(),
            expiresAt: proposal.expiresAt.toISOString(),
          })),
        })
      })
    },
    async decide(
      ownerId: string,
      agentId: string,
      id: string,
      accept: boolean,
    ) {
      return db.transaction(async (tx) => {
        const bot = await lockBot(tx, ownerId, agentId)
        if (!bot) return "missing"
        const [row] = await tx
          .select({ proposal: botChangeProposals, run: agentRuns })
          .from(botChangeProposals)
          .innerJoin(agentRuns, eq(agentRuns.id, botChangeProposals.runId))
          .where(
            and(
              eq(botChangeProposals.id, id),
              eq(botChangeProposals.agentId, agentId),
            ),
          )
          .limit(1)
        if (!row) return "missing"
        const { proposal, run } = row
        if (run.agentId !== agentId) return "missing"
        if (proposal.status === (accept ? "accepted" : "dismissed")) return "ok"
        if (
          proposal.status !== "pending" ||
          !proposal.text ||
          proposal.expiresAt.getTime() <= Date.now()
        )
          return "conflict"
        if (accept) {
          if (!bot.enabled || run.state !== "completed") return "conflict"
          const gate = await ownerDirectBotAccess(tx, run)
          if (!gate || gate.ownerId !== ownerId) return "conflict"
          if (proposal.kind === "memory") {
            if (!bot.memoryEnabled) return "conflict"
            const existing = await tx
              .select({ id: agentMemoryNotes.id })
              .from(agentMemoryNotes)
              .where(eq(agentMemoryNotes.agentId, agentId))
              .limit(agentMemoryLimit)
            if (existing.length >= agentMemoryLimit) return "conflict"
            await tx
              .insert(agentMemoryNotes)
              .values({ agentId, text: proposal.text })
          } else {
            const config = readAgentConfiguration(bot.configuration)
            if (hash(config.instructions) !== proposal.baseHash)
              return "conflict"
            if (config.instructions !== proposal.text) {
              await recordPersonaVersion(
                tx,
                agentId,
                config.instructions,
                "proposal",
              )
              await tx
                .update(agents)
                .set({
                  configuration: { ...config, instructions: proposal.text },
                })
                .where(eq(agents.id, agentId))
            }
          }
        }
        await tx
          .update(botChangeProposals)
          .set({ status: accept ? "accepted" : "dismissed", text: null })
          .where(eq(botChangeProposals.id, id))
        return "ok"
      })
    },
    async history(ownerId: string, agentId: string) {
      return db.transaction(async (tx) => {
        const bot = await lockBot(tx, ownerId, agentId)
        if (!bot) return undefined
        const rows = await tx
          .select()
          .from(personaVersions)
          .where(eq(personaVersions.agentId, agentId))
          .orderBy(desc(personaVersions.createdAt), desc(personaVersions.id))
          .limit(50)
        return personaHistorySchema.parse({
          instructions: readAgentConfiguration(bot.configuration).instructions,
          items: rows.map((row) => ({
            ...row,
            createdAt: row.createdAt.toISOString(),
          })),
        })
      })
    },
    async rollback(ownerId: string, agentId: string, versionId: string) {
      return db.transaction(async (tx) => {
        const bot = await lockBot(tx, ownerId, agentId)
        if (!bot?.enabled) return false
        const [row] = await tx
          .select()
          .from(personaVersions)
          .where(
            and(
              eq(personaVersions.agentId, agentId),
              eq(personaVersions.id, versionId),
            ),
          )
          .limit(1)
        if (!row) return false
        const config = readAgentConfiguration(bot.configuration)
        if (config.instructions !== row.instructions) {
          await recordPersonaVersion(
            tx,
            agentId,
            config.instructions,
            "rollback",
          )
          await tx
            .update(agents)
            .set({
              configuration: { ...config, instructions: row.instructions },
            })
            .where(eq(agents.id, agentId))
        }
        return true
      })
    },
  }
}
