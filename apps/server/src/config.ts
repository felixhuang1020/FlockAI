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
