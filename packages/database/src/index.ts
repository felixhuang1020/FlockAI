import { withDeadline } from "@flockai/shared"
import { SQL } from "bun"
import { sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/bun-sql"
import { readDatabaseUrl } from "./config"
import { flockai } from "./schema"

export function openReadinessProbe(databaseUrl: string | undefined) {
  const client = new SQL(readDatabaseUrl(databaseUrl), {
    max: 1,
    connectionTimeout: 2,
    connection: { statement_timeout: 2_000 },
  })
  const db = drizzle(client)

  // Health requests share the in-flight probe so they cannot build an unbounded query queue.
  let pending: Promise<void> | undefined

  return {
    check: () => {
      pending ??= db
        .execute<{ migrated: boolean }>(
          sql`select to_regnamespace(${flockai.schemaName}) is not null as migrated`,
        )
        .then(([row]) => {
          if (!row?.migrated) {
            throw new Error("Initial database migration is required")
          }
        })
        .finally(() => {
          pending = undefined
        })

      const probe = pending
      return withDeadline(2_500, () => probe)
    },
    close: () => client.close({ timeout: 2 }),
  }
}
