import { expect, test } from "bun:test"
import { readServerConfig } from "./config"

test("uses local server defaults", () => {
  expect(readServerConfig({})).toEqual({
    appOrigin: "http://127.0.0.1:3000",
    port: 3001,
  })
})

test("rejects non-origin values and invalid ports", () => {
  expect(() =>
    readServerConfig({ APP_ORIGIN: "https://example.test/path" }),
  ).toThrow("APP_ORIGIN")
  expect(() => readServerConfig({ APP_ORIGIN: "*" })).toThrow("APP_ORIGIN")
  expect(() => readServerConfig({ SERVER_PORT: "0" })).toThrow("SERVER_PORT")
})
