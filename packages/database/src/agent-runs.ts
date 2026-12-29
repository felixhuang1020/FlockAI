import {
  type AgentConfiguration,
  type AgentFailure,
  type AgentLimits,
  type AgentRunInput,
  type AgentRunMode,
  agentConfigurationSchema,
  proposeAgentToolName,
  proposeBotChangeToolName,
  submitAgentRunSchema,
} from "@flockai/protocol"
import {
  canExecuteTool,
  defaultToolRegistry,
  resolveAllowedTools,
  sanitizeConfirmedTools,
  type ToolRegistry,
} from "@flockai/tools"
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { readAgentConfiguration } from "./agent-configuration"
import { ownerDirectBotAccess, ownerDirectMemory } from "./agent-memory"
import { checkPrimaryOwnerDirectAccess } from "./agent-proposals"
import { proposeBotChange } from "./bot-changes"
import { getMembership, lockConversation } from "./groups"
import type { Database } from "./index"
import { appendMessage, type Transaction } from "./message-write"
import {
  actors,
  agentDailyBudget,
  agentDisplayName,
  agentRunEvents,
  agentRuns,
  agents,
  agentToolPermissions,
  conversationMembers,
  conversations,
  messages,
  toolExecutions,
  users,
} from "./schema"

export type AgentRun = typeof agentRuns.$inferSelect
export type AgentClaim = { runId: string; leaseId: string }
type Query = Database | Transaction
type EventKind = typeof agentRunEvents.$inferInsert.kind
const maxClaims = 3
const maxAttempts = 3

const triggerActors = alias(actors, "run_trigger_actor")
const agentActors = alias(actors, "run_agent_actor")
const triggerMembers = alias(conversationMembers, "run_trigger_member")
const agentMembers = alias(conversationMembers, "run_agent_member")

type Access = {
  ownerId: string
  isPrimary: boolean
  configuration: unknown
  conversationType: "direct" | "group"
  visibleAfterSeq: bigint
  membershipVersion: number
  agentVisibleAfterSeq: bigint | null
  agentMembershipVersion: number | null
}

async function event(tx: Transaction, run: AgentRun, kind: EventKind) {
  await tx
    .insert(agentRunEvents)
    .values({ runId: run.id, revision: run.revision, kind })
}

async function activeAccess(
  tx: Transaction,
  run: Pick<AgentRun, "agentId" | "actorId" | "conversationId"> & {
    replyActorId?: string | null
  },
  includeArchived = false,
): Promise<Access | undefined> {
  const conditions: (SQL | undefined)[] = [
    eq(agents.id, run.agentId),
    includeArchived ? undefined : eq(agents.enabled, true),
  ]
  if (run.replyActorId) {
    // IM chat runs require the Agent itself to remain an active member.
    conditions.push(
      eq(agentActors.id, run.replyActorId),
      isNotNull(agentMembers.actorId),
    )
  }
  const [row] = await tx
    .select({
      ownerId: agents.ownerId,
      isPrimary: agents.isPrimary,
      configuration: agents.configuration,
      conversationType: conversations.type,
      visibleAfterSeq: triggerMembers.visibleAfterSeq,
      membershipVersion: triggerMembers.membershipVersion,
      agentVisibleAfterSeq: agentMembers.visibleAfterSeq,
      agentMembershipVersion: agentMembers.membershipVersion,
    })
    .from(agents)
    .innerJoin(conversations, eq(conversations.id, run.conversationId))
    .innerJoin(
      triggerActors,
      and(eq(triggerActors.id, run.actorId), eq(triggerActors.type, "human")),
    )
    .innerJoin(
      triggerMembers,
      and(
        eq(triggerMembers.conversationId, run.conversationId),
        eq(triggerMembers.actorId, run.actorId),
        isNull(triggerMembers.removedAt),
      ),
    )
    .leftJoin(agentActors, eq(agentActors.agentId, agents.id))
    .leftJoin(
      agentMembers,
      and(
        eq(agentMembers.conversationId, run.conversationId),
        eq(agentMembers.actorId, agentActors.id),
        isNull(agentMembers.removedAt),
      ),
    )
    // Membership mutations serialize on the conversation FOR UPDATE row lock,
    // which finish() holds while calling this. Avoid extra join row locks here.
    .where(and(...conditions))
  if (!row) return undefined
  return {
    ...row,
    configuration: row.configuration,
    agentVisibleAfterSeq: row.agentVisibleAfterSeq ?? null,
    agentMembershipVersion: row.agentMembershipVersion ?? null,
  }
}

function isAccessCurrent(
  run: Pick<AgentRun, "membershipVersion" | "agentMembershipVersion">,
  access: Access | undefined,
) {
  return (
    !!access &&
    access.membershipVersion === run.membershipVersion &&
    (run.agentMembershipVersion === null ||
      access.agentMembershipVersion === run.agentMembershipVersion)
  )
}

async function stillAuthorized(tx: Transaction, run: AgentRun) {
  return isAccessCurrent(run, await activeAccess(tx, run))
}

async function trigger(
  tx: Transaction,
  input: { triggerMessageId: string; conversationId: string; actorId: string },
  boundary: bigint,
) {
  const [row] = await tx
    .select({ seq: messages.seq })
    .from(messages)
    .where(
      and(
        eq(messages.id, input.triggerMessageId),
        eq(messages.conversationId, input.conversationId),
        eq(messages.senderActorId, input.actorId),
        gt(messages.seq, boundary),
      ),
    )
  return row
}

async function messageSeqVisible(
  tx: Transaction,
  messageId: string,
  conversationId: string,
  boundary: bigint,
) {
  const [row] = await tx
    .select({ seq: messages.seq })
    .from(messages)
    .where(
      and(
        eq(messages.id, messageId),
        eq(messages.conversationId, conversationId),
        gt(messages.seq, boundary),
      ),
    )
  return row
}

async function readRun(query: Query, id: string) {
  const [run] = await query.select().from(agentRuns).where(eq(agentRuns.id, id))
  return run
}

function currentLease(claim: AgentClaim) {
  return and(
    eq(agentRuns.id, claim.runId),
    eq(agentRuns.state, "running"),
    eq(agentRuns.leaseId, claim.leaseId),
    gt(agentRuns.leaseUntil, sql`clock_timestamp()`),
  )
}

async function lockClaim(tx: Transaction, claim: AgentClaim) {
  const [run] = await tx
    .select()
    .from(agentRuns)
    .where(currentLease(claim))
    .for("update")
  return run
}

async function finish(
  tx: Transaction,
  run: AgentRun,
  state: "completed" | "failed" | "cancelled",
  error?: AgentFailure,
  output?: string,
  resultMessageId?: string,
) {
  const [result] = await tx
    .update(agentRuns)
    .set({
      state,
      resultMessageId,
      error: error ?? null,
      output: state === "completed" ? output : "",
      finishedAt: sql`clock_timestamp()`,
      leaseId: null,
      leaseUntil: null,
      revision: run.revision + 1,
    })
    .where(eq(agentRuns.id, run.id))
    .returning()
  if (!result) throw new Error("Locked run missing")
  await tx
    .update(toolExecutions)
    .set({ state: "interrupted", finishedAt: sql`clock_timestamp()` })
    .where(
      and(
        eq(toolExecutions.runId, run.id),
        eq(toolExecutions.state, "running"),
      ),
    )
  await event(tx, result, state)
  return result
}

export async function enqueueAgentRun(
  tx: Transaction,
  input: AgentRunInput,
  attempt: number,
  options: {
    previousRunId?: string
    replyActorId?: string
    confirmedTools?: string[]
    toolRegistry?: ToolRegistry
    runMode?: AgentRunMode
  } = {},
) {
  const access = await activeAccess(tx, {
    ...input,
    replyActorId: options.replyActorId,
  })
  if (!access) return undefined
  const boundary =
    access.agentVisibleAfterSeq !== null &&
    access.agentVisibleAfterSeq > access.visibleAfterSeq
      ? access.agentVisibleAfterSeq
      : access.visibleAfterSeq
  if (!(await trigger(tx, input, boundary))) return undefined
  const runMode: AgentRunMode = options.runMode ?? "smart"
  const configuration = {
    ...readAgentConfiguration(access.configuration),
    runMode,
    isPrimary: access.isPrimary,
  }
  const granted =
    runMode === "quick"
      ? []
      : (
          await tx
            .select({ name: agentToolPermissions.name })
            .from(agentToolPermissions)
            .where(eq(agentToolPermissions.agentId, input.agentId))
        ).map(({ name }) => name)
  const registry = options.toolRegistry ?? defaultToolRegistry
  const confirmedTools =
    runMode === "quick"
      ? []
      : sanitizeConfirmedTools(options.confirmedTools, registry)
  const baseAllowedTools = resolveAllowedTools({
    requested: granted,
    confirmedTools,
    registry,
  })
  const proposeEligible =
    runMode !== "quick" &&
    access.isPrimary &&
    (await checkPrimaryOwnerDirectAccess(tx, input)).eligible
  const changeEligible =
    runMode !== "quick" && !!(await ownerDirectBotAccess(tx, input))
  const allowedTools = [
    ...new Set([
      ...baseAllowedTools,
      ...(proposeEligible ? [proposeAgentToolName] : []),
      ...(changeEligible ? [proposeBotChangeToolName] : []),
    ]),
  ].sort()
  const [created] = await tx
    .insert(agentRuns)
    .values({
      ...input,
      attempt,
      previousRunId: options.previousRunId,
      replyActorId: options.replyActorId,
      confirmedTools,
      allowedTools,
      membershipVersion: access.membershipVersion,
      agentMembershipVersion: options.replyActorId
        ? access.agentMembershipVersion
        : null,
      configuration,
    })
    .onConflictDoNothing({
      target: [
        agentRuns.agentId,
        agentRuns.triggerMessageId,
        agentRuns.attempt,
      ],
    })
    .returning()
  if (created) {
    await event(tx, created, "queued")
    return created
  }
  const [existing] = await tx
    .select()
    .from(agentRuns)
    .where(
      and(
        eq(agentRuns.agentId, input.agentId),
        eq(agentRuns.triggerMessageId, input.triggerMessageId),
        eq(agentRuns.attempt, attempt),
        eq(agentRuns.membershipVersion, access.membershipVersion),
      ),
    )
  return existing
}

export function createAgentRunStore(
  db: Database,
  options: { toolRegistry?: ToolRegistry } = {},
) {
  const toolRegistry = options.toolRegistry ?? defaultToolRegistry
  return {
    async ready() {
      const [row] = await db.execute<{ ready: boolean }>(sql`select
        to_regclass('flockai.agents') is not null
        and to_regclass('flockai.agent_runs') is not null
        and to_regclass('flockai.agent_tool_permissions') is not null
        and to_regclass('flockai.tool_executions') is not null
        and to_regclass('flockai.agent_run_events') is not null
        and to_regclass('flockai.agent_daily_budget') is not null
        and exists (select 1 from pg_attribute where attrelid = to_regclass('flockai.agent_runs') and attname = 'result_message_id' and not attisdropped)
        and exists (select 1 from pg_attribute where attrelid = to_regclass('flockai.agent_runs') and attname = 'agent_membership_version' and not attisdropped) as ready`)
      if (!row?.ready) throw new Error("Harness migrations are required")
    },
    async configure(
      ownerId: string,
      configuration: AgentConfiguration,
      tools: readonly string[] = [],
    ) {
      return db.transaction(async (tx) => {
        const [agent] = await tx
          .insert(agents)
          .values({
            ownerId,
            configuration: agentConfigurationSchema.parse(configuration),
          })
          .returning({ id: agents.id })
        if (!agent) throw new Error("Agent insert returned no row")
        if (tools.length)
          await tx
            .insert(agentToolPermissions)
            .values(tools.map((name) => ({ agentId: agent.id, name })))
        return agent.id
      })
    },
    submit: (input: AgentRunInput, runMode?: AgentRunMode) =>
      db.transaction((tx) =>
        enqueueAgentRun(tx, submitAgentRunSchema.parse(input), 1, {
          ...(runMode ? { runMode } : {}),
        }),
      ),
    async retry(
      id: string,
      actorId: string,
      options: { viewerUserId?: string; confirmedTools?: string[] } = {},
    ) {
      return db.transaction(async (tx) => {
        const prior = await readRun(tx, id)
        if (prior?.state !== "failed" || prior.attempt >= maxAttempts)
          return undefined
        const access = await activeAccess(tx, prior)
        if (!access || !isAccessCurrent(prior, access)) return undefined
        if (prior.replyActorId) {
          const viewer = await getMembership(tx, prior.conversationId, actorId)
          if (!viewer) return undefined
          const visibleTrigger = await messageSeqVisible(
            tx,
            prior.triggerMessageId,
            prior.conversationId,
            viewer.visibleAfterSeq,
          )
          if (!visibleTrigger) return undefined
          if (
            prior.actorId !== actorId &&
            (!options.viewerUserId || access.ownerId !== options.viewerUserId)
          )
            return undefined
        } else if (prior.actorId !== actorId) {
          return undefined
        }
        const [newer] = await tx
          .select({ id: agentRuns.id })
          .from(agentRuns)
          .where(
            and(
              eq(agentRuns.agentId, prior.agentId),
              eq(agentRuns.triggerMessageId, prior.triggerMessageId),
              gt(agentRuns.attempt, prior.attempt),
            ),
          )
          .limit(1)
        if (newer) return undefined
        const { agentId, conversationId, triggerMessageId } = prior
        return enqueueAgentRun(
          tx,
          {
            agentId,
            conversationId,
            triggerMessageId,
            actorId: prior.actorId,
          },
          prior.attempt + 1,
          {
            previousRunId: prior.id,
            replyActorId: prior.replyActorId ?? undefined,
            confirmedTools: options.confirmedTools,
            toolRegistry,
            runMode:
              readAgentConfiguration(prior.configuration).runMode ?? "smart",
          },
        )
      })
    },
    async view(id: string, actorId: string) {
      return db.transaction(async (tx) => {
        const run = await readRun(tx, id)
        if (run?.actorId !== actorId || !(await stillAuthorized(tx, run)))
          return undefined
        const events = await tx
          .select()
          .from(agentRunEvents)
          .where(eq(agentRunEvents.runId, id))
          .orderBy(asc(agentRunEvents.revision))
        const tools = await tx
          .select({
            id: toolExecutions.id,
            name: toolExecutions.name,
            state: toolExecutions.state,
            claim: toolExecutions.claim,
            createdAt: toolExecutions.createdAt,
            finishedAt: toolExecutions.finishedAt,
          })
          .from(toolExecutions)
          .where(eq(toolExecutions.runId, id))
          .orderBy(asc(toolExecutions.createdAt))
        const {
          state,
          attempt,
          previousRunId,
          output,
          revision,
          inputTokens,
          outputTokens,
          error,
        } = run
        return {
          id,
          state,
          attempt,
          previousRunId,
          output,
          revision,
          inputTokens,
          outputTokens,
          error,
          events,
          tools,
        }
      })
    },
    async cancel(
      id: string,
      actorId: string,
      options: { viewerUserId?: string } = {},
    ) {
      return db.transaction(async (tx) => {
        const [run] = await tx
          .select()
          .from(agentRuns)
          .where(eq(agentRuns.id, id))
          .for("update")
        if (!run || !["queued", "running"].includes(run.state)) return false
        if (!run.replyActorId) {
          if (run.actorId !== actorId || !(await stillAuthorized(tx, run)))
            return false
          await finish(tx, run, "cancelled")
          return true
        }
        const viewer = await getMembership(tx, run.conversationId, actorId)
        if (!viewer) return false
        const isTrigger = run.actorId === actorId
        const isAgentOwner =
          !!options.viewerUserId &&
          (await activeAccess(tx, run))?.ownerId === options.viewerUserId
        if (!isTrigger && !isAgentOwner) return false
        await finish(tx, run, "cancelled")
        return true
      })
    },
    async claim(id: string, leaseMs: number, limits: AgentLimits) {
      return db.transaction(async (tx) => {
        const [run] = await tx
          .select()
          .from(agentRuns)
          .where(eq(agentRuns.id, id))
          .for("update")
        if (run?.state !== "queued") return { status: "ignored" } as const
        const access = await activeAccess(tx, run)
        if (!access || !isAccessCurrent(run, access)) {
          await finish(tx, run, "failed", "ACCESS_REVOKED")
          return { status: "ignored" } as const
        }
        await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, access.ownerId))
          .for("no key update")
        const [running] = await tx
          .select({ count: count() })
          .from(agentRuns)
          .innerJoin(agents, eq(agents.id, agentRuns.agentId))
          .where(
            and(
              eq(agents.ownerId, access.ownerId),
              eq(agentRuns.state, "running"),
            ),
          )
        const [sameScope] = await tx
          .select({ id: agentRuns.id })
          .from(agentRuns)
          .where(
            and(
              eq(agentRuns.agentId, run.agentId),
              eq(agentRuns.conversationId, run.conversationId),
              eq(agentRuns.state, "running"),
            ),
          )
          .limit(1)
        if ((running?.count ?? 0) >= limits.concurrency || sameScope)
          return { status: "busy" } as const
        const day = new Date().toISOString().slice(0, 10)
        const reserve = limits.totalTokens
        const [budget] =
          reserve <= limits.dailyTokens
            ? await tx
                .insert(agentDailyBudget)
                .values({
                  ownerId: access.ownerId,
                  day,
                  reservedTokens: reserve,
                })
                .onConflictDoUpdate({
                  target: [agentDailyBudget.ownerId, agentDailyBudget.day],
                  set: {
                    reservedTokens: sql`${agentDailyBudget.reservedTokens} + ${reserve}`,
                  },
                  setWhere: lte(
                    agentDailyBudget.reservedTokens,
                    limits.dailyTokens - reserve,
                  ),
                })
                .returning({ day: agentDailyBudget.day })
            : []
        if (!budget) {
          await finish(tx, run, "failed", "BUDGET_EXCEEDED")
          return { status: "ignored" } as const
        }
        const leaseId = crypto.randomUUID()
        const [claimed] = await tx
          .update(agentRuns)
          .set({
            state: "running",
            leaseId,
            leaseUntil: sql`clock_timestamp() + ${leaseMs} * interval '1 millisecond'`,
            claims: run.claims + 1,
            revision: run.revision + 1,
          })
          .where(eq(agentRuns.id, run.id))
          .returning()
        if (!claimed) throw new Error("Claimed run missing")
        await event(tx, claimed, "started")
        return {
          status: "claimed",
          run: claimed,
          claim: { runId: run.id, leaseId },
          group: access.conversationType === "group",
        } as const
      })
    },
    async context(claim: AgentClaim) {
      return db.transaction(async (tx) => {
        const run = await lockClaim(tx, claim)
        if (!run) return undefined
        const access = await activeAccess(tx, run)
        if (!access || !isAccessCurrent(run, access)) return undefined
        const boundary =
          run.agentMembershipVersion !== null &&
          access.agentVisibleAfterSeq !== null &&
          access.agentVisibleAfterSeq > access.visibleAfterSeq
            ? access.agentVisibleAfterSeq
            : access.visibleAfterSeq
        const anchor = await trigger(tx, run, boundary)
        if (!anchor) return undefined
        if (access.conversationType === "group") {
          const rows = await tx
            .select({
              text: sql<string>`coalesce(nullif(${messages.text}, ''), '[附件消息]')`,
              own: sql<boolean>`${messages.senderActorId} = ${run.actorId}`,
              assistant: sql<boolean>`${messages.senderActorId} = ${run.replyActorId}`,
              senderName: sql<string>`coalesce(${users.name}, ${agentDisplayName})`,
            })
            .from(messages)
            .innerJoin(actors, eq(actors.id, messages.senderActorId))
            .leftJoin(users, eq(users.id, actors.userId))
            .leftJoin(agents, eq(agents.id, actors.agentId))
            .where(
              and(
                eq(messages.conversationId, run.conversationId),
                gt(messages.seq, boundary),
                lte(messages.seq, anchor.seq),
              ),
            )
            .orderBy(desc(messages.seq))
            .limit(40)
          return rows.reverse()
        }
        const rows = await tx
          .select({
            text: sql<string>`coalesce(nullif(${messages.text}, ''), '[附件消息]')`,
            own: sql<boolean>`${messages.senderActorId} = ${run.actorId}`,
            ...(run.replyActorId
              ? {
                  assistant: sql<boolean>`${messages.senderActorId} = ${run.replyActorId}`,
                }
              : {}),
          })
          .from(messages)
          .where(
            and(
              eq(messages.conversationId, run.conversationId),
              gt(messages.seq, boundary),
              lte(messages.seq, anchor.seq),
            ),
          )
          .orderBy(desc(messages.seq))
          .limit(40)
        return rows.reverse()
      })
    },
    async changeAvailable(claim: AgentClaim) {
      return db.transaction(async (tx) => {
        const run = await lockClaim(tx, claim)
        return (
          !!run &&
          run.allowedTools.includes(proposeBotChangeToolName) &&
          (await stillAuthorized(tx, run)) &&
          !!(await ownerDirectBotAccess(tx, run))
        )
      })
    },
    proposeChange: (claim: AgentClaim, input: unknown) =>
      proposeBotChange(db, claim.runId, claim.leaseId, input),
    async memory(claim: AgentClaim) {
      return db.transaction(async (tx) => {
        const run = await lockClaim(tx, claim)
        if (!run) return []
        const access = await activeAccess(tx, run)
        if (
          !access ||
          !isAccessCurrent(run, access) ||
          access.conversationType !== "direct"
        )
          return []
        return ownerDirectMemory(tx, run)
      })
    },
    async check(claim: AgentClaim) {
      return db.transaction(async (tx) => {
        const run = await lockClaim(tx, claim)
        return !!run && stillAuthorized(tx, run)
      })
    },
    async snapshot(
      claim: AgentClaim,
      output: string,
      usage: { inputTokens: number; outputTokens: number },
    ) {
      return db.transaction(async (tx) => {
        const run = await lockClaim(tx, claim)
        if (!run || !(await stillAuthorized(tx, run))) return false
        const revision = run.revision + 1
        await tx
          .update(agentRuns)
          .set({
            output,
            revision,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
          })
          .where(eq(agentRuns.id, run.id))
        await event(tx, { ...run, revision }, "snapshot")
        return true
      })
    },
    async finish(
      claim: AgentClaim,
      result: { output: string } | { error: AgentFailure },
    ) {
      return db.transaction(async (tx) => {
        const run = await lockClaim(tx, claim)
        if (!run) return false
        // Acquire the conversation before the agent, matching message submission.
        const access =
          "output" in result && run.replyActorId
            ? await lockConversation(
                tx,
                run.conversationId,
                run.actorId,
                "update",
              )
            : undefined
        if (access === null || !(await stillAuthorized(tx, run)))
          await finish(tx, run, "failed", "ACCESS_REVOKED")
        else if ("error" in result)
          await finish(tx, run, "failed", result.error)
        else {
          const reply =
            access && run.replyActorId
              ? await appendMessage(tx, access.conversation, {
                  senderActorId: run.replyActorId,
                  clientMessageId: run.id,
                  text: result.output,
                  format: "markdown",
                })
              : undefined
          await finish(
            tx,
            run,
            "completed",
            undefined,
            result.output,
            reply?.id,
          )
        }
        return true
      })
    },
    async startTool(claim: AgentClaim, name: string, callId: string) {
      if (!/^[\w.-]{1,160}$/.test(callId)) return undefined
      return db.transaction(async (tx) => {
        const run = await lockClaim(tx, claim)
        const quickRun = run
          ? readAgentConfiguration(run.configuration).runMode === "quick"
          : false
        if (
          !run?.allowedTools.includes(name) ||
          quickRun ||
          !(await stillAuthorized(tx, run))
        )
          return undefined
        if (name === proposeAgentToolName) {
          // Harness-only primary-bot tool: never reads or requires agent_tool_permissions.
          const gate = await checkPrimaryOwnerDirectAccess(tx, run)
          if (!gate.eligible) return undefined
        } else if (name === proposeBotChangeToolName) {
          if (!(await ownerDirectBotAccess(tx, run))) return undefined
        } else {
          if (
            !canExecuteTool({
              name,
              allowedTools: run.allowedTools,
              confirmedTools: run.confirmedTools,
              registry: toolRegistry,
            })
          )
            return undefined
          const [permission] = await tx
            .select()
            .from(agentToolPermissions)
            .where(
              and(
                eq(agentToolPermissions.agentId, run.agentId),
                eq(agentToolPermissions.name, name),
              ),
            )
            .for("share")
          if (!permission) return undefined
        }
        const [row] = await tx
          .insert(toolExecutions)
          .values({
            runId: run.id,
            claim: run.claims,
            name,
            callId,
            state: "running",
          })
          .onConflictDoNothing()
          .returning({ id: toolExecutions.id })
        return row?.id
      })
    },
    async finishTool(claim: AgentClaim, id: string, success: boolean) {
      return db.transaction(async (tx) => {
        const run = await lockClaim(tx, claim)
        if (!run || !(await stillAuthorized(tx, run))) return false
        const [updated] = await tx
          .update(toolExecutions)
          .set({
            state: success ? "completed" : "failed",
            finishedAt: sql`clock_timestamp()`,
          })
          .where(
            and(
              eq(toolExecutions.id, id),
              eq(toolExecutions.runId, run.id),
              eq(toolExecutions.claim, run.claims),
              eq(toolExecutions.state, "running"),
            ),
          )
          .returning({ id: toolExecutions.id })
        return !!updated
      })
    },
    async recover() {
      return db.transaction(async (tx) => {
        const expired = await tx
          .select()
          .from(agentRuns)
          .where(
            and(
              eq(agentRuns.state, "running"),
              lt(agentRuns.leaseUntil, sql`now()`),
            ),
          )
          .limit(20)
          .for("update", { skipLocked: true })
        for (const run of expired) {
          if (run.claims >= maxClaims) {
            await finish(tx, run, "failed", "WORKER_LOST")
            continue
          }
          await tx
            .update(toolExecutions)
            .set({ state: "interrupted", finishedAt: sql`clock_timestamp()` })
            .where(
              and(
                eq(toolExecutions.runId, run.id),
                eq(toolExecutions.state, "running"),
              ),
            )
          const revision = run.revision + 1
          await tx
            .update(agentRuns)
            .set({
              state: "queued",
              leaseId: null,
              leaseUntil: null,
              output: "",
              revision,
            })
            .where(eq(agentRuns.id, run.id))
          await event(tx, { ...run, revision }, "queued")
        }
      })
    },
    pendingJobs: () =>
      db
        .select({
          id: agentRunEvents.id,
          runId: agentRunEvents.runId,
          claims: agentRuns.claims,
        })
        .from(agentRunEvents)
        .innerJoin(
          agentRuns,
          and(
            eq(agentRuns.id, agentRunEvents.runId),
            eq(agentRuns.revision, agentRunEvents.revision),
          ),
        )
        .where(
          and(
            eq(agentRuns.state, "queued"),
            eq(agentRunEvents.kind, "queued"),
            or(
              isNull(agentRunEvents.deliveredAt),
              lt(
                agentRunEvents.deliveredAt,
                sql`now() - interval '15 seconds'`,
              ),
            ),
          ),
        )
        .orderBy(asc(agentRunEvents.occurredAt), asc(agentRunEvents.id))
        .limit(20),
    async markJobDelivered(id: string) {
      await db
        .update(agentRunEvents)
        .set({ deliveredAt: sql`clock_timestamp()` })
        .where(
          and(eq(agentRunEvents.id, id), eq(agentRunEvents.kind, "queued")),
        )
    },
  }
}

export type AgentRunStore = ReturnType<typeof createAgentRunStore>
