import {
  AgentExecutionError,
  createBotChangeToolDefinition,
  createProposeAgentToolDefinition,
  executeAgent,
  type ModelResolver,
} from "@flockai/agent"
import {
  type AgentRunStore,
  checkPrimaryOwnerDirectAccess,
  type Database,
  resolveAndCreateProposal,
} from "@flockai/database"
import {
  type AgentLimits,
  agentJobSchema,
  type PlatformModelCatalogEntry,
  proposeAgentToolName,
  proposeBotChangeToolName,
} from "@flockai/protocol"
import { defaultToolRegistry, type ToolRegistry } from "@flockai/tools"
import { DelayedError, Queue, Worker } from "bullmq"
import { Redis } from "ioredis"

const queueName = "agent-runs"

function report(code: string) {
  console.error(JSON.stringify({ level: "error", code }))
}

async function abortable<T>(
  signal: AbortSignal,
  task: () => Promise<T>,
): Promise<T> {
  signal.throwIfAborted()
  let abort: (() => void) | undefined
  try {
    return await Promise.race([
      new Promise<never>((_, reject) => {
        abort = () => reject(signal.reason)
        signal.addEventListener("abort", abort, { once: true })
      }),
      task(),
    ])
  } finally {
    if (abort) signal.removeEventListener("abort", abort)
  }
}

export function createAgentWorker({
  store,
  redisUrl,
  limits,
  resolveModel,
  prefix = "flockai-agent",
  toolRegistry,
  proposalContext,
}: {
  store: AgentRunStore
  redisUrl: string
  limits: AgentLimits
  resolveModel: ModelResolver
  prefix?: string
  toolRegistry?: ToolRegistry
  proposalContext?: {
    db: Database
    catalog: readonly PlatformModelCatalogEntry[]
  }
}) {
  const producer = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    commandTimeout: 2000,
    enableOfflineQueue: false,
  })
  const consumer = new Redis(redisUrl, { maxRetriesPerRequest: null })
  producer.on("error", () => report("AGENT_REDIS_PRODUCER"))
  consumer.on("error", () => report("AGENT_REDIS_CONSUMER"))
  const queue = new Queue(queueName, { connection: producer, prefix })
  queue.on("error", () => report("AGENT_QUEUE_ERROR"))

  const worker = new Worker(
    queueName,
    async (job, token) => {
      const input = agentJobSchema.safeParse(job.data)
      if (!input.success) return
      const result = await store.claim(
        input.data.runId,
        limits.timeoutMs + 5_000,
        limits,
      )
      if (result.status === "busy") {
        await job.moveToDelayed(Date.now() + 500, token)
        throw new DelayedError()
      }
      if (result.status !== "claimed") return
      const { claim, run, group } = result
      const control = new AbortController()
      const timeout = AbortSignal.timeout(limits.timeoutMs)
      const signal = AbortSignal.any([control.signal, timeout])
      let checking = false
      const checkTimer = setInterval(() => {
        if (checking) return
        checking = true
        void store
          .check(claim)
          .then((allowed) => {
            if (!allowed)
              control.abort(new AgentExecutionError("ACCESS_REVOKED"))
          })
          .catch(() => {
            control.abort(new AgentExecutionError("MODEL_FAILED"))
          })
          .finally(() => {
            checking = false
          })
      }, 200)

      try {
        const output = await abortable(signal, async () => {
          const history = await store.context(claim)
          if (!history) throw new AgentExecutionError("ACCESS_REVOKED")
          signal.throwIfAborted()
          const runMode = run.configuration.runMode ?? "smart"
          const runLimits =
            runMode === "quick"
              ? { ...limits, steps: Math.min(1, limits.steps), toolCalls: 0 }
              : limits
          const baseAllowedTools = runMode === "quick" ? [] : run.allowedTools
          let effectiveRegistry: ToolRegistry =
            toolRegistry ?? defaultToolRegistry
          let effectiveAllowedTools = baseAllowedTools
          const proposeAvailable =
            Boolean(proposalContext) &&
            runMode !== "quick" &&
            run.allowedTools.includes(proposeAgentToolName)
          if (proposeAvailable && proposalContext) {
            // Live DB re-check on every run: eligibility cannot be forged by stale snapshot or prompt.
            const gate = await checkPrimaryOwnerDirectAccess(
              proposalContext.db,
              {
                agentId: run.agentId,
                actorId: run.actorId,
                conversationId: run.conversationId,
              },
            )
            if (gate.eligible && gate.ownerUserId) {
              const proposeDef = createProposeAgentToolDefinition((input) =>
                resolveAndCreateProposal(proposalContext.db, {
                  runId: run.id,
                  input,
                  catalog: proposalContext.catalog,
                }),
              )
              const inner = effectiveRegistry
              effectiveRegistry = {
                get: (name) =>
                  name === proposeAgentToolName ? proposeDef : inner.get(name),
                has: (name) => name === proposeAgentToolName || inner.has(name),
                names: () => [
                  ...new Set([...inner.names(), proposeAgentToolName]),
                ],
              }
            } else {
              effectiveAllowedTools = baseAllowedTools.filter(
                (name) => name !== proposeAgentToolName,
              )
            }
          } else {
            effectiveAllowedTools = baseAllowedTools.filter(
              (name) => name !== proposeAgentToolName,
            )
          }
          if (
            !group &&
            runMode !== "quick" &&
            (await store.changeAvailable(claim))
          ) {
            const changeDef = createBotChangeToolDefinition((input) =>
              store.proposeChange(claim, input),
            )
            const inner = effectiveRegistry
            effectiveRegistry = {
              get: (name) =>
                name === proposeBotChangeToolName ? changeDef : inner.get(name),
              has: (name) =>
                name === proposeBotChangeToolName || inner.has(name),
              names: () => [
                ...new Set([...inner.names(), proposeBotChangeToolName]),
              ],
            }
          } else {
            effectiveAllowedTools = effectiveAllowedTools.filter(
              (name) => name !== proposeBotChangeToolName,
            )
          }
          return executeAgent({
            history,
            memory: group ? [] : await store.memory(claim),
            group,
            registry: effectiveRegistry,
            limits: runLimits,
            signal,
            model: await resolveModel(run.configuration.model, {
              agentId: run.agentId,
            }),
            instructions: run.configuration.instructions,
            isPrimary: run.configuration.isPrimary ?? false,
            ...(run.configuration.skills
              ? { skills: run.configuration.skills }
              : {}),
            allowedTools: effectiveAllowedTools,
            hooks: {
              check: () => store.check(claim),
              snapshot: (text, usage) =>
                store.snapshot(claim, text, {
                  inputTokens: run.inputTokens + usage.inputTokens,
                  outputTokens: run.outputTokens + usage.outputTokens,
                }),
              startTool: (name, id) => store.startTool(claim, name, id),
              finishTool: (id, ok) => store.finishTool(claim, id, ok),
            },
          })
        })
        await store.finish(claim, { output })
      } catch (error) {
        await store.finish(claim, {
          error:
            error instanceof AgentExecutionError
              ? error.code
              : timeout.aborted
                ? "TIMEOUT"
                : "MODEL_FAILED",
        })
      } finally {
        clearInterval(checkTimer)
      }
    },
    { connection: consumer, prefix, concurrency: limits.concurrency },
  )
  worker.on("error", () => report("AGENT_WORKER_ERROR"))
  worker.on("failed", () => report("AGENT_JOB_FAILED"))

  async function dispatch() {
    await store.recover()
    if (producer.status !== "ready") return
    for (const item of await store.pendingJobs()) {
      const job = await queue.add(
        "execute",
        { runId: item.runId },
        {
          jobId: item.id,
          delay: item.claims ? 500 * 2 ** (item.claims - 1) : 0,
          attempts: 3,
          backoff: { type: "exponential", delay: 500 },
          removeOnComplete: { age: 3600, count: 1000 },
          removeOnFail: { age: 3600, count: 1000 },
        },
      )
      if (await job.isFailed()) await job.retry()
      await store.markJobDelivered(item.id)
    }
  }

  let delivery: Promise<void> | undefined
  let retryAt = 0
  const timer = setInterval(() => {
    if (Date.now() < retryAt) return
    delivery ??= dispatch()
      .catch(() => {
        retryAt = Date.now() + 2_000
        report("AGENT_OUTBOX_ERROR")
      })
      .finally(() => {
        delivery = undefined
      })
  }, 250)

  return {
    ready: async () => {
      await Promise.all([worker.waitUntilReady(), queue.waitUntilReady()])
    },
    async close() {
      clearInterval(timer)
      try {
        await Promise.all([delivery, worker.close()])
        await queue.close()
      } finally {
        producer.disconnect()
        consumer.disconnect()
      }
    },
  }
}
