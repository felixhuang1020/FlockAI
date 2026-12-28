export function readDatabaseUrl(value: string | undefined): string {
  const url = URL.parse(value ?? "")
  if (
    !url ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    url.pathname.length < 2
  ) {
    throw new Error(
      "DATABASE_URL must be a PostgreSQL URL with a database name",
    )
  }
  return url.href
}
