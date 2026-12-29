import { openDatabase } from "@flockai/database"
import {
  cleanupOrphanAttachments,
  createS3AttachmentStorage,
} from "@flockai/im"
import { readS3Config, readServerConfig } from "./config"

const config = readS3Config(process.env)
if (!config) {
  console.error("S3/RustFS is not configured")
  process.exit(1)
}
const ttlHours = Number(process.env.ATTACHMENT_ORPHAN_TTL_HOURS ?? "24")
if (!Number.isSafeInteger(ttlHours) || ttlHours < 1 || ttlHours > 720) {
  console.error(
    "ATTACHMENT_ORPHAN_TTL_HOURS must be an integer between 1 and 720",
  )
  process.exit(1)
}
const { appOrigin } = readServerConfig(process.env)
const storage = createS3AttachmentStorage({ ...config, appOrigin })
const database = openDatabase(process.env.DATABASE_URL)
try {
  const result = await cleanupOrphanAttachments(database.db, storage, {
    olderThanMs: ttlHours * 3_600_000,
  })
  console.info(
    JSON.stringify({
      level: "info",
      code: "ORPHAN_ATTACHMENTS_CLEANED",
      ...result,
    }),
  )
} finally {
  await database.close()
}
