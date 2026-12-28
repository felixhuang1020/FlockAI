import { defineConfig, devices } from "@playwright/test"
import { testDatabaseUrl } from "./tests/test-database"

const webOrigin = "http://127.0.0.1:3300"
const apiOrigin = "http://127.0.0.1:3301"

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
