import {
  type AgentConfiguration,
  type AgentFailure,
  type AgentLimits,
  type AgentRunInput,
  agentConfigurationSchema,
  submitAgentRunSchema,
} from "@flockai/protocol"
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm"
import type { Database } from "./index"
import {
  actors,
  agentDailyBudget,
  agentRunEvents,
  agentRuns,
  agents,
  agentToolPermissions,
  conversationMembers,
  messages,
  toolExecutions,
  users,
} from "./schema"

export type AgentRun = typeof agentRuns.$inferSelect
export type AgentClaim = { runId: string; leaseId: string }
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0]
type Query = Database | Transaction
type EventKind = typeof agentRunEvents.$inferInsert.kind
const maxClaims = 3
const maxAttempts = 3

async function event(tx: Transaction, run: AgentRun, kind: EventKind) {
  await tx
    .insert(agentRunEvents)
    .values({ runId: run.id, revision: run.revision, kind })
}

async function activeAccess(
  tx: Transaction,
  run: Pick<AgentRun, "agentId" | "actorId" | "conversationId">,
) {
  const [row] = await tx
    .select({
      ownerId: agents.ownerId,
      configuration: agents.configuration,
      visibleAfterSeq: conversationMembers.visibleAfterSeq,
      membershipVersion: conversationMembers.membershipVersion,
    })
    .from(agents)
    .innerJoin(
      actors,
      and(eq(actors.userId, agents.ownerId), eq(actors.id, run.actorId)),
    )
    .innerJoin(
      conversationMembers,
      and(
        eq(conversationMembers.actorId, actors.id),
        eq(conversationMembers.conversationId, run.conversationId),
      ),
    )
    .where(
      and(
        eq(agents.id, run.agentId),
        eq(agents.enabled, true),
        isNull(conversationMembers.removedAt),
      ),
    )
    .for("share")
  return row
}

async function trigger(
  tx: Transaction,
  input: AgentRunInput,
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

async function stillAuthorized(tx: Transaction, run: AgentRun) {
  const access = await activeAccess(tx, run)
  return !!access && access.membershipVersion === run.membershipVersion
}

async function finish(
  tx: Transaction,
  run: AgentRun,
  state: "completed" | "failed" | "cancelled",
  error?: AgentFailure,
  output?: string,
) {
  const [result] = await tx
    .update(agentRuns)
    .set({
      state,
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

export function createAgentRunStore(db: Database) {
  async function enqueue(
    tx: Transaction,
    input: AgentRunInput,
    attempt: number,
    previousRunId?: string,
  ) {
    const access = await activeAccess(tx, input)
    if (!access || !(await trigger(tx, input, access.visibleAfterSeq)))
      return undefined
    const configuration = agentConfigurationSchema.parse(access.configuration)
    const allowedTools = (
      await tx
        .select({ name: agentToolPermissions.name })
        .from(agentToolPermissions)
        .where(eq(agentToolPermissions.agentId, input.agentId))
    ).map(({ name }) => name)
    const [created] = await tx
      .insert(agentRuns)
      .values({
        ...input,
        attempt,
        previousRunId,
        configuration,
        allowedTools,
        membershipVersion: access.membershipVersion,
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

  return {
    async ready() {
      const [row] = await db.execute<{ ready: boolean }>(sql`select
        to_regclass('flockai.agents') is not null
        and to_regclass('flockai.agent_runs') is not null
        and to_regclass('flockai.agent_tool_permissions') is not null
        and to_regclass('flockai.tool_executions') is not null
        and to_regclass('flockai.agent_run_events') is not null
        and to_regclass('flockai.agent_daily_budget') is not null as ready`)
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
    submit: (input: AgentRunInput) =>
      db.transaction((tx) => enqueue(tx, submitAgentRunSchema.parse(input), 1)),
    async retry(id: string, actorId: string) {
      return db.transaction(async (tx) => {
        const prior = await readRun(tx, id)
        if (
          !prior ||
          prior.actorId !== actorId ||
          prior.state !== "failed" ||
          prior.attempt >= maxAttempts ||
          !(await stillAuthorized(tx, prior))
        )
          return undefined
        const { agentId, conversationId, triggerMessageId } = prior
        return enqueue(
          tx,
          { agentId, conversationId, triggerMessageId, actorId },
          prior.attempt + 1,
          prior.id,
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
    async cancel(id: string, actorId: string) {
      return db.transaction(async (tx) => {
        const [run] = await tx
          .select()
          .from(agentRuns)
          .where(eq(agentRuns.id, id))
          .for("update")
        if (
          !run ||
          run.actorId !== actorId ||
          !["queued", "running"].includes(run.state) ||
          !(await stillAuthorized(tx, run))
        )
          return false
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
        if (!access || access.membershipVersion !== run.membershipVersion) {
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
        } as const
      })
    },
    async context(claim: AgentClaim) {
      return db.transaction(async (tx) => {
        const run = await lockClaim(tx, claim)
        if (!run) return undefined
        const access = await activeAccess(tx, run)
        if (!access || access.membershipVersion !== run.membershipVersion)
          return undefined
        const anchor = await trigger(tx, run, access.visibleAfterSeq)
        if (!anchor) return undefined
        const rows = await tx
          .select({
            text: messages.text,
            own: sql<boolean>`${messages.senderActorId} = ${run.actorId}`,
          })
          .from(messages)
          .where(
            and(
              eq(messages.conversationId, run.conversationId),
              gt(messages.seq, access.visibleAfterSeq),
              lte(messages.seq, anchor.seq),
            ),
          )
          .orderBy(desc(messages.seq))
          .limit(40)
        return rows.reverse()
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
        if (!(await stillAuthorized(tx, run)))
          await finish(tx, run, "failed", "ACCESS_REVOKED")
        else if ("error" in result)
          await finish(tx, run, "failed", result.error)
        else await finish(tx, run, "completed", undefined, result.output)
        return true
      })
    },
    async startTool(claim: AgentClaim, name: string, callId: string) {
      if (!/^[\w.-]{1,160}$/.test(callId)) return undefined
      return db.transaction(async (tx) => {
        const run = await lockClaim(tx, claim)
        if (
          !run?.allowedTools.includes(name) ||
          !(await stillAuthorized(tx, run))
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
