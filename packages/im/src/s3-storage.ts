import crypto from "node:crypto"
import type { AttachmentStorage } from "./attachments"

export type S3StorageConfig = {
  endpoint: string
  publicEndpoint: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  region: string
  appOrigin: string
}

function hmac(key: Buffer | string, value: string): Buffer {
  return crypto.createHmac("sha256", key).update(value).digest()
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex")
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

async function signedS3Request(
  config: S3StorageConfig,
  method: "HEAD" | "PUT",
  rawQuery = "",
  body = "",
) {
  const query = rawQuery
    ? rawQuery
        .split("&")
        .filter(Boolean)
        .map((part) => {
          const [key = "", val = ""] = part.split("=")
          return `${encodeURIComponent(key)}=${encodeURIComponent(val)}`
        })
        .sort()
        .join("&")
    : ""
  const url = new URL(
    `${config.endpoint}/${config.bucket}${query ? `?${query}` : ""}`,
  )
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "")
  const date = amzDate.slice(0, 8)
  const scope = `${date}/${config.region}/s3/aws4_request`
  const payloadHash = sha256Hex(body)
  const headers: Record<string, string> = {
    host: url.host,
    "x-amz-date": amzDate,
    "x-amz-content-sha256": payloadHash,
  }
  if (body) headers["content-type"] = "application/xml"
  const sortedNames = Object.keys(headers).sort()
  const signedHeaders = sortedNames.join(";")
  const canonicalHeaders = sortedNames
    .map((name) => `${name}:${headers[name]}\n`)
    .join("")
  const canonicalRequest = [
    method,
    `/${config.bucket}`,
    query,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n")
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n")
  const signingKey = hmac(
    hmac(
      hmac(hmac(`AWS4${config.secretAccessKey}`, date), config.region),
      "s3",
    ),
    "aws4_request",
  )
  const signature = crypto
    .createHmac("sha256", signingKey)
    .update(stringToSign)
    .digest("hex")
  return fetch(url, {
    method,
    headers: {
      ...headers,
      authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
    body: body || undefined,
  })
}

export function createS3AttachmentStorage(
  config: S3StorageConfig,
): AttachmentStorage {
  const common = {
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    bucket: config.bucket,
    region: config.region,
  }
  const internal = new Bun.S3Client({ ...common, endpoint: config.endpoint })
  const publicClient = new Bun.S3Client({
    ...common,
    endpoint: config.publicEndpoint,
  })

  return {
    async ensureBucket() {
      const created = await signedS3Request(config, "PUT")
      if (!created.ok) {
        const text = await created.text()
        if (
          created.status !== 409 ||
          (!text.includes("BucketAlreadyOwnedByYou") &&
            !text.includes("BucketAlreadyExists"))
        ) {
          throw new Error(
            `S3 bucket creation failed with status ${created.status}`,
          )
        }
      }
      const corsXml = `<CORSConfiguration><CORSRule><AllowedOrigin>${escapeXml(config.appOrigin)}</AllowedOrigin><AllowedMethod>PUT</AllowedMethod><AllowedMethod>GET</AllowedMethod><AllowedMethod>HEAD</AllowedMethod><AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader><MaxAgeSeconds>3000</MaxAgeSeconds></CORSRule></CORSConfiguration>`
      const cors = await signedS3Request(config, "PUT", "cors=", corsXml)
      if (!cors.ok)
        throw new Error(
          `S3 bucket CORS configuration failed with status ${cors.status}`,
        )
    },

    async checkBucket() {
      try {
        const response = await signedS3Request(config, "HEAD")
        return response.ok
      } catch {
        return false
      }
    },

    async presignUpload(objectKey, expiresIn) {
      return publicClient.file(objectKey).presign({ method: "PUT", expiresIn })
    },

    async presignDownload(objectKey, responseMime, expiresIn) {
      return publicClient
        .file(objectKey)
        .presign({ method: "GET", expiresIn, type: responseMime })
    },

    async stat(objectKey) {
      try {
        const stat = await internal.file(objectKey).stat()
        return { size: stat.size }
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code
        if (code === "NoSuchKey" || code === "NotFound") return null
        throw error
      }
    },

    readHead: (objectKey, byteCount) =>
      internal.file(objectKey).slice(0, byteCount).bytes(),

    readAll: (objectKey) => internal.file(objectKey).bytes(),

    async writeObject(objectKey, bytes) {
      await internal.file(objectKey).write(Buffer.from(bytes))
    },

    async deleteObject(objectKey) {
      await internal.file(objectKey).delete()
    },
  }
}
