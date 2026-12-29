import { describe, expect, test } from "bun:test"
import {
  apiErrorSchema,
  healthPath,
  healthSchema,
  readinessPath,
  readinessSchema,
} from "@flockai/protocol"
import { createApp } from "./app"

const origin = "http://127.0.0.1:3000"

describe("health endpoints", () => {
  test("liveness succeeds without probing PostgreSQL", async () => {
    let probes = 0
    const app = createApp(origin, async () => {
      probes++
    })
    const response = await app.request(healthPath, {
      headers: { Origin: origin },
    })

    expect(response.status).toBe(200)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin)
    expect(healthSchema.parse(await response.json())).toEqual({ status: "ok" })
    expect(probes).toBe(0)
  })

  test("readiness recovers when PostgreSQL becomes available", async () => {
    let available = false
    const app = createApp(origin, async () => {
      if (!available) throw new Error("private database details")
    })

    const failed = await app.request(readinessPath)
    expect(failed.status).toBe(503)
    expect(failed.headers.get("Cache-Control")).toBe("no-store")
    const error = apiErrorSchema.parse(await failed.json())
    expect(error).toEqual({
      code: "DEPENDENCY_UNAVAILABLE",
      message: "Database is not ready",
      requestId: expect.any(String),
    })
    expect(error.requestId.length).toBeGreaterThan(0)

    available = true
    const ready = await app.request(readinessPath)
    expect(ready.status).toBe(200)
    expect(readinessSchema.parse(await ready.json())).toEqual({
      status: "ready",
    })
  })

  test("does not grant CORS access to other origins", async () => {
    const app = createApp(origin, async () => {})
    const response = await app.request(healthPath, {
      headers: { Origin: "https://example.test" },
    })
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull()
    expect(response.headers.get("Vary")).toContain("Origin")
  })

  test("unknown routes have a stable 404 error", async () => {
    const app = createApp(origin, async () => {})
    const response = await app.request("/api/v1/missing")

    expect(response.status).toBe(404)
    expect(apiErrorSchema.parse(await response.json()).code).toBe("NOT_FOUND")
  })
})

describe("security response headers and error redaction", () => {
  test("sets hardening headers and redacts unexpected exception details", async () => {
    const app = createApp(origin, async () => {})
    app.get("/api/v1/test-throw", () => {
      throw new Error("postgres://secret-user:secret-pass@internal:5432/db")
    })
    const response = await app.request("/api/v1/test-throw")
    expect(response.status).toBe(500)
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect(response.headers.get("X-Frame-Options")).toBe("DENY")
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer")
    const raw = await response.text()
    expect(raw).not.toContain("secret-pass")
    expect(raw).not.toContain("postgres://")
    expect(apiErrorSchema.parse(JSON.parse(raw)).code).toBe("INTERNAL_ERROR")
  })
})
