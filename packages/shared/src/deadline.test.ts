import { expect, test } from "bun:test"
import { withDeadline } from "./index"

test("returns a result before the deadline", async () => {
  expect(await withDeadline(100, async () => "ready")).toBe("ready")
})

test("aborts the operation and rejects when the deadline expires", async () => {
  let observedAbort = false
  const result = withDeadline(20, (signal) => {
    return new Promise((resolve) => {
      signal.addEventListener("abort", () => {
        observedAbort = true
        resolve("late")
      })
    })
  })
  await expect(result).rejects.toThrow("Operation timed out")
  expect(observedAbort).toBe(true)
})
