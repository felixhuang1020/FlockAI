import { defineConfig, devices } from "@playwright/test"
import { testDatabaseUrl } from "./tests/test-database"
import { testS3Credentials, testS3Endpoint } from "./tests/test-storage"

const webOrigin = "http://127.0.0.1:3300"
const apiOrigin = "http://127.0.0.1:3301"
const s3Endpoint = testS3Endpoint()

export default defineConfig({
  testDir: "./tests/e2e",
  // Agent E2E tests run in-process workers with distinct mock models over a shared
  // PostgreSQL outbox, so files must not execute workers concurrently.
  workers: 1,
  use: { ...devices["Desktop Chrome"], baseURL: webOrigin },
  webServer: [
    {
      command: "bun apps/server/src/index.ts",
      url: `${apiOrigin}/api/v1/readyz`,
      env: {
        DATABASE_URL: testDatabaseUrl(),
        SERVER_PORT: "3301",
        APP_ORIGIN: webOrigin,
        BETTER_AUTH_URL: webOrigin,
        BETTER_AUTH_SECRET:
          "isolated-playwright-secret-only-never-use-in-production",
        NODE_ENV: "test",
        AGENT_MODELS: '[{"provider":"mock","model":"local"}]',
        AUTH_SIGN_UP_LIMIT: "200",
        AUTH_SIGN_IN_LIMIT: "200",
        S3_ENDPOINT: s3Endpoint,
        S3_PUBLIC_ENDPOINT: s3Endpoint,
        S3_BUCKET: "flockai-e2e-uploads",
        S3_ACCESS_KEY_ID: testS3Credentials.accessKeyId,
        S3_SECRET_ACCESS_KEY: testS3Credentials.secretAccessKey,
        MODEL_CREDENTIALS_SECRET: "m7-6-e2e-master-secret-0123456789abcdef",
        MODEL_ALLOW_PRIVATE_BASE_URL: "true",
      },
    },
    {
      command: "bun --filter @flockai/web dev",
      url: webOrigin,
      env: {
        PORT: "3300",
        SERVER_PORT: "3301",
        INTERNAL_API_ORIGIN: apiOrigin,
        NEXT_PUBLIC_API_ORIGIN: apiOrigin,
        NEXT_PUBLIC_WS_ORIGIN: apiOrigin,
      },
    },
  ],
})
