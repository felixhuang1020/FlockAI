import { expect, test } from "bun:test"
import {
  readAttachmentLimits,
  readAuthConfig,
  readS3Config,
  readServerConfig,
} from "./config"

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

test("validates attachment limits and optional S3/RustFS configuration", () => {
  expect(readAttachmentLimits({}).maxBytes).toBe(10 * 1024 * 1024)
  expect(() => readAttachmentLimits({ ATTACHMENT_MAX_BYTES: "100" })).toThrow(
    "ATTACHMENT_MAX_BYTES",
  )
  expect(() =>
    readAttachmentLimits({ ATTACHMENT_MAX_PER_MESSAGE: "0" }),
  ).toThrow("ATTACHMENT_MAX_PER_MESSAGE")
  expect(readS3Config({})).toBeNull()
  expect(() => readS3Config({ S3_ENDPOINT: "http://127.0.0.1:59000" })).toThrow(
    "S3_BUCKET",
  )
  const s3 = readS3Config({
    S3_ENDPOINT: "http://rustfs:9000",
    S3_PUBLIC_ENDPOINT: "https://storage.example.test",
    S3_BUCKET: "flockai-uploads",
    S3_ACCESS_KEY_ID: "access",
    S3_SECRET_ACCESS_KEY: "secret-key",
  })
  expect(s3).toEqual({
    endpoint: "http://rustfs:9000",
    publicEndpoint: "https://storage.example.test",
    bucket: "flockai-uploads",
    accessKeyId: "access",
    secretAccessKey: "secret-key",
    region: "us-east-1",
  })
  expect(() =>
    readS3Config({
      S3_ENDPOINT: "ftp://rustfs:9000",
      S3_BUCKET: "Bad_Bucket!",
      S3_ACCESS_KEY_ID: "access",
      S3_SECRET_ACCESS_KEY: "secret",
    }),
  ).toThrow()
})
