import { createAuth } from "@flockai/auth"
import {
  createAgentChatView,
  openDatabase,
  openReadinessProbe,
} from "@flockai/database"
import {
  createAttachmentService,
  createIm,
  createS3AttachmentStorage,
} from "@flockai/im"
import { websocket } from "@hono/bun"
import { createApp } from "./app"
import {
  readAttachmentLimits,
  readAuthConfig,
  readImConfig,
  readS3Config,
  readServerConfig,
} from "./config"
import { createRealtime } from "./realtime"

const { appOrigin, port } = readServerConfig(process.env)
const { authOrigin, secret, limits } = readAuthConfig(process.env, appOrigin)
const database = openDatabase(process.env.DATABASE_URL)
const readiness = openReadinessProbe(process.env.DATABASE_URL)
const auth = createAuth(database.db, authOrigin, secret, limits)
const im = createIm(database.db)
const agentViews = createAgentChatView(database.db)
const imLimits = readImConfig(process.env)
const attachmentLimits = readAttachmentLimits(process.env)
const s3Config = readS3Config(process.env)
const s3Storage = s3Config
  ? createS3AttachmentStorage({ ...s3Config, appOrigin })
  : undefined
// init / storage:init owns explicit CORS setup; startup only creates a missing bucket.
if (s3Storage && !(await s3Storage.checkBucket()))
  await s3Storage.ensureBucket()
const attachmentService = createAttachmentService(database.db, s3Storage, {
  maxBytes: attachmentLimits.maxBytes,
  uploadUrlTtlSeconds: attachmentLimits.uploadUrlTtlSeconds,
  downloadUrlTtlSeconds: attachmentLimits.downloadUrlTtlSeconds,
})
const realtime = createRealtime({
  auth,
  db: database.db,
  im,
  appOrigin,
  limits: imLimits,
})
const app = createApp(
  appOrigin,
  async () => {
    await readiness.check()
    if (s3Storage && !(await s3Storage.checkBucket()))
      throw new Error("Object storage bucket is not ready")
  },
  { auth, db: database.db },
  {
    im,
    realtime,
    limits: imLimits,
    attachments: { service: attachmentService, limits: attachmentLimits },
    modelConnections: {
      ...(process.env.MODEL_CREDENTIALS_SECRET?.trim()
        ? { masterSecret: process.env.MODEL_CREDENTIALS_SECRET.trim() }
        : {}),
      allowPrivateBaseUrl: process.env.MODEL_ALLOW_PRIVATE_BASE_URL === "true",
    },
  },
)
let delivery: Promise<void> | undefined
let retryDeliveryAt = 0
const outboxTimer = setInterval(() => {
  if (Date.now() < retryDeliveryAt) return
  delivery ??= im
    .flushOutbox(realtime.publish)
    .then(() =>
      agentViews.flush(
        async ({ id, occurredAt, runId, conversationId, memberIds }) => {
          const payload = await agentViews.summaryById(runId)
          if (payload)
            await realtime.publish(
              {
                version: 1,
                eventId: id,
                occurredAt: occurredAt.toISOString(),
                conversationId,
                type: "agent.run.updated",
                payload,
              },
              memberIds,
            )
        },
      ),
    )
    .catch(() => {
      retryDeliveryAt = Date.now() + 2_000
      console.error(
        JSON.stringify({ level: "error", code: "OUTBOX_DELIVERY_FAILED" }),
      )
    })
    .finally(() => {
      delivery = undefined
    })
}, 250)

const server = Bun.serve({
  hostname: process.env.SERVER_HOST ?? "127.0.0.1",
  port,
  fetch: app.fetch,
  websocket: {
    ...websocket,
    maxPayloadLength: 4096,
    backpressureLimit: 128 * 1024,
    closeOnBackpressureLimit: true,
    idleTimeout: 45,
  },
})
console.info(`FlockAI API listening at ${server.url}`)

async function shutdown() {
  try {
    clearInterval(outboxTimer)
    realtime.stop()
    await server.stop()
    await delivery
    await Promise.all([database.close(), readiness.close()])
  } catch {
    console.error("FlockAI API shutdown failed")
    process.exitCode = 1
  }
}

process.once("SIGINT", shutdown)
process.once("SIGTERM", shutdown)
