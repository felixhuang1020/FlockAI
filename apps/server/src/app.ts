import type { Auth } from "@flockai/auth"
import type { Database } from "@flockai/database"
import type { Im } from "@flockai/im"
import {
  type ApiError,
  type HealthResponse,
  healthPath,
  type ReadinessResponse,
  readinessPath,
} from "@flockai/protocol"
import { Hono } from "hono"
import { cors } from "hono/cors"
import { requestId } from "hono/request-id"
import type { AttachmentRouteOptions } from "./attachment-routes"
import type { ImConfig } from "./config"
import type { ModelConnectionRouteOptions } from "./model-connection-routes"
import { type IdentityEnv, mountIdentityRoutes } from "./identity-routes"
import { mountImRoutes } from "./im-routes"
import type { Realtime } from "./realtime"

export function createApp(
  appOrigin: string,
  checkDatabase: () => Promise<void>,
  identity?: { auth: Auth; db: Database },
  messaging?: {
    im: Im
    realtime: Realtime
    limits: ImConfig
    attachments?: AttachmentRouteOptions
    modelConnections?: ModelConnectionRouteOptions
  },
) {
  const app = new Hono<IdentityEnv>()
  app.use("*", requestId({ headerName: "" }))
  app.use("*", async (c, next) => {
    c.header("X-Content-Type-Options", "nosniff")
    c.header("Referrer-Policy", "no-referrer")
    c.header("X-Frame-Options", "DENY")
    await next()
  })
  const healthCors = cors({ origin: [appOrigin], allowMethods: ["GET"] })
  app.use(healthPath, healthCors)
  app.use(readinessPath, healthCors)
  if (identity) {
    mountIdentityRoutes(app, {
      ...identity,
      appOrigin,
      onSignOut: messaging?.realtime.revokeSession,
    })
    if (messaging) {
      mountImRoutes(app, { ...identity, ...messaging, appOrigin })
      messaging.realtime.mount(app)
    }
  }

  app.get(healthPath, (c) => {
    c.header("Cache-Control", "no-store")
    return c.json({ status: "ok" } satisfies HealthResponse)
  })

  app.get(readinessPath, async (c) => {
    c.header("Cache-Control", "no-store")
    try {
      await checkDatabase()
      return c.json({ status: "ready" } satisfies ReadinessResponse)
    } catch {
      return c.json(
        {
          code: "DEPENDENCY_UNAVAILABLE",
          message: "Database is not ready",
          requestId: c.get("requestId"),
        } satisfies ApiError,
        503,
      )
    }
  })

  app.notFound((c) =>
    c.json(
      {
        code: "NOT_FOUND",
        message: "Route not found",
        requestId: c.get("requestId"),
      } satisfies ApiError,
      404,
    ),
  )
  app.onError((_error, c) => {
    const id = c.get("requestId")
    console.error(
      JSON.stringify({ level: "error", code: "INTERNAL_ERROR", requestId: id }),
    )
    return c.json(
      {
        code: "INTERNAL_ERROR",
        message: "Internal server error",
        requestId: id,
      } satisfies ApiError,
      500,
    )
  })

  return app
}
