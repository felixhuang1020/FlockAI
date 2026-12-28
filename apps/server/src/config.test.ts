import { expect, test } from "bun:test"
import { readAuthConfig, readServerConfig } from "./config"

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

test("requires an explicit auth secret and matching public origin", () => {
  const origin = "http://127.0.0.1:3000"
  const secret = "test-only-local-secret-at-least-32-characters"
  expect(readAuthConfig({ BETTER_AUTH_SECRET: secret }, origin)).toEqual({
    authOrigin: origin,
    secret,
    limits: { windowSeconds: 60, signUp: 10, signIn: 20 },
  })
  expect(() => readAuthConfig({ BETTER_AUTH_SECRET: "short" }, origin)).toThrow(
    "BETTER_AUTH_SECRET",
  )
  expect(() =>
    readAuthConfig(
      { BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: "https://other.test" },
      origin,
    ),
  ).toThrow("BETTER_AUTH_URL")
  expect(() =>
    readAuthConfig(
      { BETTER_AUTH_SECRET: secret, NODE_ENV: "production" },
      origin,
    ),
  ).toThrow("HTTPS")
})
