export function testDatabaseUrl() {
  const url = URL.parse(process.env.TEST_DATABASE_URL ?? "")
  if (
    !url ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.pathname !== "/flockai_test"
  ) {
    throw new Error(
      "TEST_DATABASE_URL must target the isolated loopback flockai_test database",
    )
  }
  return url.href
}
