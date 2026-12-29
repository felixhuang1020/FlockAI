import { SQL } from "bun"
import { drizzle } from "drizzle-orm/bun-sql"
import { migrate } from "drizzle-orm/bun-sql/migrator"
import { readDatabaseUrl } from "./config"

try {
  const client = new SQL(readDatabaseUrl(process.env.DATABASE_URL), {
    max: 1,
    connectionTimeout: 5,
  })
  try {
    await migrate(drizzle(client), {
      migrationsFolder:
        process.env.MIGRATIONS_FOLDER ?? `${import.meta.dir}/../drizzle`,
    })
    console.info("Database migrations applied")
  } finally {
    await client.close({ timeout: 2 })
  }
} catch {
  console.error(
    "Database migration failed. Check DATABASE_URL, PostgreSQL and migration permissions.",
  )
  process.exitCode = 1
}
