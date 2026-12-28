import { openReadinessProbe } from "@flockai/database"
import { createApp } from "./app"
import { readServerConfig } from "./config"

const { appOrigin, port } = readServerConfig(process.env)
const database = openReadinessProbe(process.env.DATABASE_URL)
const app = createApp(appOrigin, database.check)

const server = Bun.serve({ hostname: "127.0.0.1", port, fetch: app.fetch })
console.info(`FlockAI API listening at ${server.url}`)

async function shutdown() {
  try {
    await server.stop()
    await database.close()
  } catch {
    console.error("FlockAI API shutdown failed")
    process.exitCode = 1
  }
}

process.once("SIGINT", shutdown)
process.once("SIGTERM", shutdown)
