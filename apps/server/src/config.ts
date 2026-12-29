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
    recallWindowHours: limit("IM_RECALL_WINDOW_HOURS", 72, 720),
  }
}

export type ImConfig = ReturnType<typeof readImConfig>

export function readAttachmentLimits(env: Record<string, string | undefined>) {
  function bounded(key: string, fallback: number, min: number, max: number) {
    const value = Number(env[key] ?? fallback)
    if (!Number.isSafeInteger(value) || value < min || value > max)
      throw new Error(`${key} must be an integer between ${min} and ${max}`)
    return value
  }
  return {
    maxBytes: bounded(
      "ATTACHMENT_MAX_BYTES",
      10 * 1024 * 1024,
      1024,
      50 * 1024 * 1024,
    ),
    maxPerMessage: bounded("ATTACHMENT_MAX_PER_MESSAGE", 4, 1, 10),
    uploadUrlTtlSeconds: bounded("S3_UPLOAD_URL_TTL_SECONDS", 300, 60, 900),
    downloadUrlTtlSeconds: bounded("S3_DOWNLOAD_URL_TTL_SECONDS", 60, 15, 600),
    downloadsPerMinute: bounded(
      "ATTACHMENT_DOWNLOADS_PER_MINUTE",
      600,
      10,
      100_000,
    ),
  }
}

export type AttachmentLimits = ReturnType<typeof readAttachmentLimits>

export function readS3Config(env: Record<string, string | undefined>) {
  const keys = [
    "S3_ENDPOINT",
    "S3_BUCKET",
    "S3_ACCESS_KEY_ID",
    "S3_SECRET_ACCESS_KEY",
  ] as const
  if (keys.every((key) => !env[key])) return null
  for (const key of keys) {
    if (!env[key]?.trim())
      throw new Error(`${key} is required when S3 is enabled`)
  }
  const endpoint = URL.parse(env.S3_ENDPOINT ?? "")
  const publicEndpoint = URL.parse(
    env.S3_PUBLIC_ENDPOINT ?? env.S3_ENDPOINT ?? "",
  )
  if (
    !endpoint ||
    !["http:", "https:"].includes(endpoint.protocol) ||
    !publicEndpoint ||
    !["http:", "https:"].includes(publicEndpoint.protocol)
  ) {
    throw new Error(
      "S3_ENDPOINT and S3_PUBLIC_ENDPOINT must be HTTP or HTTPS URLs",
    )
  }
  const bucket = env.S3_BUCKET?.trim() ?? ""
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim() ?? ""
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim() ?? ""
  if (!/^[a-z0-9][a-z0-9.-]{2,62}$/.test(bucket))
    throw new Error("S3_BUCKET must be a valid S3 bucket name")
  if (!accessKeyId || !secretAccessKey)
    throw new Error("S3 credentials must not be blank")
  return {
    endpoint: endpoint.origin,
    publicEndpoint: publicEndpoint.origin,
    bucket,
    accessKeyId,
    secretAccessKey,
    region: env.S3_REGION?.trim() || "us-east-1",
  }
}
