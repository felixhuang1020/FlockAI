export function internalApiOrigin() {
  const origin = URL.parse(
    process.env.INTERNAL_API_ORIGIN ??
      `http://127.0.0.1:${process.env.SERVER_PORT ?? "3001"}`,
  )
  if (
    !origin ||
    !["http:", "https:"].includes(origin.protocol) ||
    origin.href !== `${origin.origin}/`
  ) {
    throw new Error("INTERNAL_API_ORIGIN must be a single HTTP or HTTPS origin")
  }
  return origin.origin
}
