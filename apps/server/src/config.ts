import { defaultAuthLimits } from "@flockai/auth"

export function readServerConfig(env: Record<string, string | undefined>) {
  const origin = URL.parse(env.APP_ORIGIN ?? "http://127.0.0.1:3000")
  if (
    !origin ||
    !["http:", "https:"].includes(origin.protocol) ||
    origin.href !== `${origin.origin}/`
  ) {
    throw new Error("APP_ORIGIN must be a single HTTP or HTTPS origin")
  }

  const port = Number(env.SERVER_PORT ?? "3001")
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("SERVER_PORT must be a port between 1 and 65535")
  }

  return { appOrigin: origin.origin, port }
}

export function readAuthConfig(
  env: Record<string, string | undefined>,
  appOrigin: string,
) {
  const authUrl = URL.parse(env.BETTER_AUTH_URL ?? appOrigin)
  if (!authUrl || authUrl.href !== `${appOrigin}/`) {
    throw new Error("BETTER_AUTH_URL must match APP_ORIGIN")
  }
  if (env.NODE_ENV === "production" && authUrl.protocol !== "https:") {
    throw new Error("Authentication requires an HTTPS origin in production")
  }

  const secret = env.BETTER_AUTH_SECRET?.trim()
  if (
    !secret ||
    secret.length < 32 ||
    secret === "replace-with-a-random-32-character-secret"
  ) {
    throw new Error(
      "BETTER_AUTH_SECRET must be a generated secret of at least 32 characters",
    )
  }
  const positiveInteger = (key: string, fallback: number) => {
    const value = Number(env[key] ?? fallback)
    if (!Number.isSafeInteger(value) || value < 1)
      throw new Error(`${key} must be a positive integer`)
    return value
  }
  return {
    authOrigin: authUrl.origin,
    secret,
    limits: {
      windowSeconds: positiveInteger(
        "AUTH_RATE_WINDOW_SECONDS",
        defaultAuthLimits.windowSeconds,
      ),
      signUp: positiveInteger("AUTH_SIGN_UP_LIMIT", defaultAuthLimits.signUp),
      signIn: positiveInteger("AUTH_SIGN_IN_LIMIT", defaultAuthLimits.signIn),
    },
  }
}

export function readImConfig(env: Record<string, string | undefined>) {
  function limit(key: string, fallback: number, maximum: number) {
    const value = Number(env[key] ?? fallback)
    if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
      throw new Error(`${key} must be an integer between 1 and ${maximum}`)
    }
    return value
  }
  return {
    pageSize: limit("IM_PAGE_SIZE", 30, 100),
    messageLength: limit("IM_MESSAGE_LENGTH", 4000, 4000),
    writesPerMinute: limit("IM_WRITES_PER_MINUTE", 120, 10000),
    socketsPerActor: limit("IM_SOCKETS_PER_ACTOR", 8, 32),
    maxSockets: limit("IM_MAX_SOCKETS", 256, 4096),
  }
}

export type ImConfig = ReturnType<typeof readImConfig>
