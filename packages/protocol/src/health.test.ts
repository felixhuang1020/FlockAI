import { expect, test } from "bun:test"
import { apiErrorSchema, healthSchema, readinessSchema } from "./index"

test("rejects a liveness response with an invalid or missing status", () => {
  expect(healthSchema.safeParse({ status: "ready" }).success).toBe(false)
  expect(healthSchema.safeParse({}).success).toBe(false)
})

test("rejects a non-ready readiness response and errors without a request ID", () => {
  expect(readinessSchema.safeParse({ status: "ok" }).success).toBe(false)
  expect(
    apiErrorSchema.safeParse({ code: "ERR", message: "Error" }).success,
  ).toBe(false)
})
