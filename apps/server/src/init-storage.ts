import { createS3AttachmentStorage } from "@flockai/im"
import { readS3Config, readServerConfig } from "./config"

const config = readS3Config(process.env)
if (!config) {
  console.error(
    "S3/RustFS is not configured. Set S3_ENDPOINT, S3_BUCKET and credentials.",
  )
  process.exit(1)
}
const { appOrigin } = readServerConfig(process.env)
const storage = createS3AttachmentStorage({ ...config, appOrigin })
await storage.ensureBucket()
if (!(await storage.checkBucket())) {
  console.error("S3/RustFS bucket check failed after initialization")
  process.exit(1)
}
console.info(`S3/RustFS bucket "${config.bucket}" is ready`)
