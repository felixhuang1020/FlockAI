import { drizzleAdapter } from "@better-auth/drizzle-adapter"
import { authSchema, type Database } from "@flockai/database"
import { authPath } from "@flockai/protocol"
import { betterAuth } from "better-auth"

export const defaultAuthLimits = { windowSeconds: 60, signUp: 10, signIn: 20 }

export function createAuth(
  db: Database,
  origin: string,
  secret: string,
  limits = defaultAuthLimits,
  extraCustomRules: Record<
    string,
    { window: number; max: number } | false
  > = {},
) {
  return betterAuth({
    appName: "FlockAI",
    baseURL: origin,
    basePath: authPath,
    secret,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: authSchema,
      transaction: true,
    }),
    emailAndPassword: { enabled: true },
    trustedOrigins: [origin],
    session: { disableSessionRefresh: true },
    advanced: {
      useSecureCookies: origin.startsWith("https:"),
      ipAddress: { ipAddressHeaders: [] },
    },
    rateLimit: {
      enabled: true,
      storage: "memory",
      customRules: {
        "/sign-up/email": { window: limits.windowSeconds, max: limits.signUp },
        "/sign-in/email": { window: limits.windowSeconds, max: limits.signIn },
        "/sign-out": false,
        ...extraCustomRules,
      },
    },
    logger: { disabled: true },
  })
}

export type Auth = ReturnType<typeof createAuth>
