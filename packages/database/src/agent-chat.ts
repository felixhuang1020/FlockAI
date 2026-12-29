import {
  type AgentRunSummary,
  type AgentSettings,
  agentProposalSchema,
  agentRunAuditSchema,
  agentRunSummarySchema,
} from "@flockai/protocol"
import {
  defaultToolRegistry,
  type ToolRegistry,
  toolLabel,
} from "@flockai/tools"
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  sql,
} from "drizzle-orm"
import { leastUsedAppearance } from "./agent-appearance"
import { readAgentConfiguration } from "./agent-configuration"
import { toProposalDto } from "./agent-proposals"
import type { AgentRun } from "./agent-runs"
import { recordPersonaVersion } from "./bot-changes"
import type { Database } from "./index"
import type { Transaction } from "./message-write"
import {
  actors,
  agentDisplayName,
  agentProposals,
  agentRunEvents,
  agentRuns,
  agents,
  agentToolPermissions,
  attachments,
  conversationMembers,
  messages,
  toolExecutions,
  users,
} from "./schema"

type Query = Database | Transaction
const toolName = "text_stats"

async function agentRecords(db: Query, ownerId: string, id?: string) {
  const rows = await db
    .select({
      id: agents.id,
      actorId: actors.id,
      configuration: agents.configuration,
      enabled: agents.enabled,
      avatar: agents.avatar,
      color: agents.color,
      description: agents.description,
      avatarAttachmentId: agents.avatarAttachmentId,
      isPrimary: agents.isPrimary,
      createdByAgentId: agents.createdByAgentId,
      tool: agentToolPermissions.name,
    })
    .from(agents)
    .innerJoin(actors, eq(actors.agentId, agents.id))
    .leftJoin(
      agentToolPermissions,
      and(
        eq(agentToolPermissions.agentId, agents.id),
        eq(agentToolPermissions.name, toolName),
      ),
    )
    .where(and(eq(agents.ownerId, ownerId), id ? eq(agents.id, id) : undefined))
    .orderBy(desc(agents.enabled), asc(agents.id))
    .limit(100)
  return rows.map(({ configuration, tool, ...row }) => ({
    ...row,
    ...readAgentConfiguration(configuration),
    textStats: !!tool,
  }))
}

async function applySettings(
  tx: Transaction,
  id: string,
  settings: AgentSettings,
) {
  const {
    name,
    instructions,
    model,
    avatar,
    color,
    description,
    avatarAttachmentId,
    skills,
    textStats,
  } = settings
  const [existingRow] = await tx
    .select({ configuration: agents.configuration })
    .from(agents)
    .where(eq(agents.id, id))
  if (!existingRow) throw new Error("Agent configuration missing")
  const preserved = readAgentConfiguration(existingRow.configuration)
  if (preserved.instructions !== instructions)
    await recordPersonaVersion(tx, id, preserved.instructions, "manual")
  await tx
    .update(agents)
    .set({
      configuration: {
        ...preserved,
        name,
        instructions,
        model,
        ...(skills !== undefined ? { skills } : {}),
      },
      avatar,
      color,
      description,
      avatarAttachmentId,
    })
    .where(eq(agents.id, id))
  if (textStats)
    await tx
      .insert(agentToolPermissions)
      .values({ agentId: id, name: toolName })
      .onConflictDoNothing()
  else
    await tx
      .delete(agentToolPermissions)
      .where(
        and(
          eq(agentToolPermissions.agentId, id),
          eq(agentToolPermissions.name, toolName),
        ),
      )
}

async function validAvatar(
  tx: Transaction,
  ownerId: string,
  id: string | null | undefined,
) {
  if (!id) return true
  const [row] = await tx
    .select({ id: attachments.id })
    .from(attachments)
    .innerJoin(actors, eq(actors.id, attachments.uploaderActorId))
    .where(
      and(
        eq(attachments.id, id),
        eq(actors.userId, ownerId),
        eq(attachments.purpose, "avatar"),
        eq(attachments.state, "ready"),
        sql`${attachments.mimeType} like 'image/%'`,
      ),
    )
    .for("share")
  return !!row
}

/**
 * Human bot creation logic on an existing transaction (shared by normal create and proposal accept).
 * Locks owner users row, enforces 100-bot limit and applies validated settings atomically.
 */
export async function createAgentInTransaction(
  tx: Transaction,
  ownerId: string,
  settings: AgentSettings,
  options: { createdByAgentId?: string | null } = {},
) {
  await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, ownerId))
    .for("no key update")
  if (!(await validAvatar(tx, ownerId, settings.avatarAttachmentId)))
    return undefined
  if ((await agentRecords(tx, ownerId)).length >= 100) return undefined
  const [created] = await tx
    .insert(agents)
    .values({
      ownerId,
      ...(await leastUsedAppearance(tx, ownerId, settings)),
      ...(options.createdByAgentId
        ? { createdByAgentId: options.createdByAgentId }
        : {}),
      configuration: {
        name: settings.name,
        instructions: settings.instructions,
        model: settings.model,
      },
    })
    .returning({ id: agents.id })
  if (!created) throw new Error("Agent record missing")
  await tx.insert(actors).values({ type: "agent", agentId: created.id })
  await applySettings(tx, created.id, settings)
  return (await agentRecords(tx, ownerId, created.id))[0]
}

export function createAgentDirectory(db: Database) {
  return {
    list: (ownerId: string) => agentRecords(db, ownerId),
    get: async (ownerId: string, id: string) =>
      (await agentRecords(db, ownerId, id))[0],
    create: (ownerId: string, settings: AgentSettings) =>
      db.transaction((tx) => createAgentInTransaction(tx, ownerId, settings)),
    update: (ownerId: string, id: string, settings: AgentSettings) =>
      db.transaction(async (tx) => {
        const [row] = await tx
          .select({ id: agents.id })
          .from(agents)
          .where(
            and(
              eq(agents.id, id),
              eq(agents.ownerId, ownerId),
              eq(agents.enabled, true),
            ),
          )
          .for("update")
        if (!row) return undefined
        if (!(await validAvatar(tx, ownerId, settings.avatarAttachmentId)))
          return undefined
        await applySettings(tx, row.id, settings)
        return (await agentRecords(tx, ownerId, row.id))[0]
      }),
    async archive(ownerId: string, id: string) {
      const [row] = await db
        .update(agents)
        .set({ enabled: false })
        .where(and(eq(agents.id, id), eq(agents.ownerId, ownerId)))
        .returning({ id: agents.id })
      return !!row
    },
    async enable(ownerId: string, id: string) {
      const [row] = await db
        .update(agents)
        .set({ enabled: true })
        .where(and(eq(agents.id, id), eq(agents.ownerId, ownerId)))
        .returning({ id: agents.id })
      if (!row) return undefined
      return (await agentRecords(db, ownerId, id))[0]
    },
  }
}

type ChatRunRow = AgentRun & { replyActorId: string }

async function summarize(
  db: Query,
  runs: AgentRun[],
  registry: ToolRegistry = defaultToolRegistry,
): Promise<AgentRunSummary[]> {
  const chatRuns = runs.filter(
    (run): run is ChatRunRow => run.replyActorId !== null,
  )
  if (!chatRuns.length) return []
  const audits = await db
    .select({
      runId: toolExecutions.runId,
      id: toolExecutions.id,
      name: toolExecutions.name,
      state: toolExecutions.state,
    })
    .from(toolExecutions)
    .where(
      inArray(
        toolExecutions.runId,
        chatRuns.map(({ id }) => id),
      ),
    )
    .orderBy(asc(toolExecutions.createdAt), asc(toolExecutions.id))
  const byRun = new Map<string, AgentRunSummary["tools"]>()
  for (const { runId, name, ...audit } of audits) {
    const list = byRun.get(runId) ?? []
    list.push({ ...audit, name, label: toolLabel(name, registry) })
    byRun.set(runId, list)
  }
  const proposalRows = await db
    .select({
      row: agentProposals,
      createdAgentName: agentDisplayName,
    })
    .from(agentProposals)
    .leftJoin(agents, eq(agents.id, agentProposals.createdAgentId))
    .where(
      inArray(
        agentProposals.sourceRunId,
        chatRuns.map(({ id }) => id),
      ),
    )
    .orderBy(asc(agentProposals.createdAt), asc(agentProposals.id))
  const proposalsByRun = new Map<string, AgentRunSummary["proposals"]>()
  for (const { row, createdAgentName } of proposalRows) {
    const dto = agentProposalSchema.parse(toProposalDto(row, createdAgentName))
    const list = proposalsByRun.get(row.sourceRunId) ?? []
    list.push(dto)
    proposalsByRun.set(row.sourceRunId, list)
  }
  return chatRuns.map((run) => {
    const {
      id,
      conversationId,
      agentId,
      actorId,
      replyActorId,
      triggerMessageId,
      resultMessageId,
      state,
      revision,
      attempt,
      previousRunId,
      error,
    } = run
    return agentRunSummarySchema.parse({
      id,
      conversationId,
      agentId,
      replyActorId,
      triggerActorId: actorId,
      agentName: readAgentConfiguration(run.configuration).name,
      triggerMessageId,
      resultMessageId,
      state,
      revision,
      attempt,
      previousRunId,
      error,
      output: state === "running" ? run.output : "",
      tools: byRun.get(id) ?? [],
      proposals: proposalsByRun.get(id) ?? [],
    })
  })
}

async function summaryById(
  db: Database,
  runId: string,
  registry: ToolRegistry,
) {
  const [row] = await db
    .select()
    .from(agentRuns)
    .where(and(eq(agentRuns.id, runId), isNotNull(agentRuns.replyActorId)))
  return (await summarize(db, row ? [row] : [], registry))[0]
}

export function createAgentChatView(
  db: Database,
  options: { toolRegistry?: ToolRegistry } = {},
) {
  const registry = options.toolRegistry ?? defaultToolRegistry
  async function get(
    viewerActorId: string,
    scope: { conversationId: string } | { runId: string },
  ) {
    const rows = await db
      .select({ run: agentRuns })
      .from(agentRuns)
      .innerJoin(
        conversationMembers,
        and(
          eq(conversationMembers.conversationId, agentRuns.conversationId),
          eq(conversationMembers.actorId, viewerActorId),
          isNull(conversationMembers.removedAt),
        ),
      )
      .innerJoin(
        messages,
        and(
          eq(messages.id, agentRuns.triggerMessageId),
          eq(messages.conversationId, agentRuns.conversationId),
        ),
      )
      .where(
        and(
          isNotNull(agentRuns.replyActorId),
          gt(messages.seq, conversationMembers.visibleAfterSeq),
          "runId" in scope
            ? eq(agentRuns.id, scope.runId)
            : eq(agentRuns.conversationId, scope.conversationId),
        ),
      )
      .orderBy(
        sql`${agentRuns.state} in ('queued','running') desc`,
        desc(agentRuns.createdAt),
        desc(agentRuns.id),
      )
      .limit("runId" in scope ? 1 : 64)
    return summarize(
      db,
      rows.map(({ run }) => run),
      registry,
    )
  }

  return {
    list: (viewerActorId: string, conversationId: string) =>
      get(viewerActorId, { conversationId }),
    get: async (viewerActorId: string, runId: string) =>
      (await get(viewerActorId, { runId }))[0],
    summaryById: (runId: string) => summaryById(db, runId, registry),
    async audit(viewerActorId: string, viewerUserId: string, runId: string) {
      const [row] = await db
        .select({
          run: agentRuns,
          ownerId: agents.ownerId,
          visibleAfterSeq: conversationMembers.visibleAfterSeq,
        })
        .from(agentRuns)
        .innerJoin(agents, eq(agents.id, agentRuns.agentId))
        .innerJoin(
          conversationMembers,
          and(
            eq(conversationMembers.conversationId, agentRuns.conversationId),
            eq(conversationMembers.actorId, viewerActorId),
            isNull(conversationMembers.removedAt),
          ),
        )
        .where(and(eq(agentRuns.id, runId), isNotNull(agentRuns.replyActorId)))
      if (!row) return undefined
      const { run } = row
      const [triggerRow] = await db
        .select({ seq: messages.seq })
        .from(messages)
        .where(
          and(
            eq(messages.id, run.triggerMessageId),
            eq(messages.conversationId, run.conversationId),
          ),
        )
      if (
        !triggerRow ||
        triggerRow.seq <= row.visibleAfterSeq ||
        (run.actorId !== viewerActorId && row.ownerId !== viewerUserId)
      )
        return undefined
      const tools = await db
        .select({
          id: toolExecutions.id,
          name: toolExecutions.name,
          state: toolExecutions.state,
          createdAt: toolExecutions.createdAt,
          finishedAt: toolExecutions.finishedAt,
        })
        .from(toolExecutions)
        .where(eq(toolExecutions.runId, run.id))
        .orderBy(asc(toolExecutions.createdAt), asc(toolExecutions.id))
      return agentRunAuditSchema.parse({
        id: run.id,
        conversationId: run.conversationId,
        agentId: run.agentId,
        replyActorId: run.replyActorId,
        triggerActorId: run.actorId,
        state: run.state,
        attempt: run.attempt,
        previousRunId: run.previousRunId,
        model: readAgentConfiguration(run.configuration).model,
        allowedTools: run.allowedTools,
        confirmedTools: run.confirmedTools,
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
        error: run.error,
        createdAt: run.createdAt.toISOString(),
        finishedAt: run.finishedAt ? run.finishedAt.toISOString() : null,
        tools: tools.map((tool) => ({
          ...tool,
          label: toolLabel(tool.name, registry),
          createdAt: tool.createdAt.toISOString(),
          finishedAt: tool.finishedAt ? tool.finishedAt.toISOString() : null,
        })),
      })
    },
    async flush(
      publish: (event: {
        id: string
        occurredAt: Date
        runId: string
        conversationId: string
        memberIds: string[]
      }) => Promise<void>,
    ) {
      const rows = await db
        .select({
          id: agentRunEvents.id,
          occurredAt: agentRunEvents.occurredAt,
          runId: agentRuns.id,
          conversationId: agentRuns.conversationId,
          memberIds: sql<string[]>`array(select ${conversationMembers.actorId}
            from ${conversationMembers}
            where ${conversationMembers.conversationId} = ${agentRuns.conversationId}
            and ${conversationMembers.removedAt} is null)`,
        })
        .from(agentRunEvents)
        .innerJoin(agentRuns, eq(agentRuns.id, agentRunEvents.runId))
        .where(
          and(
            isNull(agentRunEvents.publishedAt),
            isNotNull(agentRuns.replyActorId),
          ),
        )
        .orderBy(asc(agentRunEvents.occurredAt), asc(agentRunEvents.id))
        .limit(64)
      // The wire carries the latest revision; superseded snapshots need no separate frame.
      const latest = new Map(rows.map((row) => [row.runId, row]))
      for (const row of latest.values()) await publish(row)
      if (rows.length)
        await db
          .update(agentRunEvents)
          .set({ publishedAt: sql`now()` })
          .where(
            inArray(
              agentRunEvents.id,
              rows.map(({ id }) => id),
            ),
          )
    },
  }
}
