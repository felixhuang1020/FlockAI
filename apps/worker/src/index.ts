import { modelResolver } from "@flockai/agent"
import { createAgentRunStore, openDatabase } from "@flockai/database"
import { agentLimitsSchema } from "@flockai/protocol"
import { createAgentWorker } from "./worker"

async function main() {
  const redis = URL.parse(process.env.REDIS_URL ?? "redis://127.0.0.1:56379")
  if (!redis || !["redis:", "rediss:"].includes(redis.protocol))
    throw new Error("Invalid Redis configuration")
  const limits = agentLimitsSchema.parse(
    JSON.parse(process.env.AGENT_LIMITS ?? "{}"),
  )
  const database = openDatabase(process.env.DATABASE_URL)
  const store = createAgentRunStore(database.db)
  try {
    await store.ready()
  } catch (error) {
    await database.close()
    throw error
  }
  const worker = createAgentWorker({
    store,
    redisUrl: redis.href,
    limits,
    resolveModel: modelResolver(process.env),
  })
  const stop = async () => {
    try {
      await worker.close()
    } finally {
      await database.close()
    }
  }
  function shutdown() {
    void stop().catch(() => {
      console.error(
        JSON.stringify({ level: "error", code: "AGENT_SHUTDOWN_FAILED" }),
      )
      process.exitCode = 1
    })
  }
  process.once("SIGTERM", shutdown)
  process.once("SIGINT", shutdown)
  await worker.ready()
  console.info(JSON.stringify({ level: "info", code: "AGENT_WORKER_READY" }))
}

void main().catch(() => {
  console.error(
    JSON.stringify({ level: "error", code: "AGENT_STARTUP_FAILED" }),
  )
  process.exitCode = 1
})
