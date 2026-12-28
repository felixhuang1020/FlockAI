import { expect, test } from "bun:test"
import { readDatabaseUrl } from "./config"

test("validates the database URL without disclosing its value", () => {
  expect(readDatabaseUrl("postgresql://127.0.0.1/flockai")).toBe(
    "postgresql://127.0.0.1/flockai",
  )
  expect(() => readDatabaseUrl("postgresql://127.0.0.1/")).toThrow(
    "DATABASE_URL",
  )
  expect(() => readDatabaseUrl(undefined)).toThrow("DATABASE_URL")
  expect(() => readDatabaseUrl("https://private-value")).not.toThrow(
    "private-value",
  )
})
