import type { Auth } from "@flockai/auth"
import type { Database } from "@flockai/database"
import {
  type ApiError,
  type HealthResponse,
  healthPath,
  type Me,
  type ReadinessResponse,
  readinessPath,
} from "@flockai/protocol"
import { Hono } from "hono"
import { cors } from "hono/cors"
import { requestId } from "hono/request-id"
import { mountIdentityRoutes } from "./identity-routes"

export function createApp(
  appOrigin: string,
  checkDatabase: () => Promise<void>,
  identity?: { auth: Auth; db: Database },
) {
  const app = new Hono<{ Variables: { requestId: string; identity: Me } }>()
  app.use("*", requestId({ headerName: "" }))
  const healthCors = cors({ origin: [appOrigin], allowMethods: ["GET"] })
  app.use(healthPath, healthCors)
  app.use(readinessPath, healthCors)
  if (identity) mountIdentityRoutes(app, { ...identity, appOrigin })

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
