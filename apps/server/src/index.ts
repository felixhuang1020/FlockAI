import { createAuth } from "@flockai/auth"
import { openDatabase, openReadinessProbe } from "@flockai/database"
import { createApp } from "./app"
import { readAuthConfig, readServerConfig } from "./config"

const { appOrigin, port } = readServerConfig(process.env)
const { authOrigin, secret, limits } = readAuthConfig(process.env, appOrigin)
const database = openDatabase(process.env.DATABASE_URL)
const readiness = openReadinessProbe(process.env.DATABASE_URL)
const auth = createAuth(database.db, authOrigin, secret, limits)
const app = createApp(appOrigin, readiness.check, { auth, db: database.db })

const server = Bun.serve({ hostname: "127.0.0.1", port, fetch: app.fetch })
console.info(`FlockAI API listening at ${server.url}`)

async function shutdown() {
  try {
    await server.stop()
    await Promise.all([database.close(), readiness.close()])
  } catch {
    console.error("FlockAI API shutdown failed")
    process.exitCode = 1
  }
}

process.once("SIGINT", shutdown)
process.once("SIGTERM", shutdown)
