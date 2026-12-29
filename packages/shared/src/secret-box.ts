import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto"

export const MODEL_SECRET_MISSING_CODE = "MODEL_CREDENTIALS_SECRET_MISSING"
const keySalt = "flockai.model-credentials.v1"

export class SecretBoxError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

export interface EncryptedSecret {
  ciphertext: string
  iv: string
  authTag: string
  last4: string
}

function deriveKey(masterSecret: string): Buffer {
  if (!masterSecret || masterSecret.trim().length < 16)
    throw new SecretBoxError(MODEL_SECRET_MISSING_CODE)
  return scryptSync(masterSecret, keySalt, 32, { maxmem: 32 * 1024 * 1024 })
}

export function encryptSecret(
  plaintext: string,
  masterSecret: string,
): EncryptedSecret {
  const key = deriveKey(masterSecret)
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ])
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    last4: plaintext.slice(-4).padStart(Math.min(4, plaintext.length), "0"),
  }
}

export function decryptSecret(
  encrypted: Pick<EncryptedSecret, "ciphertext" | "iv" | "authTag">,
  masterSecret: string,
): string {
  const key = deriveKey(masterSecret)
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(encrypted.iv, "base64"),
  )
  decipher.setAuthTag(Buffer.from(encrypted.authTag, "base64"))
  try {
    return Buffer.concat([
      decipher.update(Buffer.from(encrypted.ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8")
  } catch {
    throw new SecretBoxError("MODEL_SECRET_DECRYPT_FAILED")
  }
}

export function masterSecretFromEnv(
  env: Record<string, string | undefined>,
): string | undefined {
  const raw = env.MODEL_CREDENTIALS_SECRET?.trim()
  return raw ? raw : undefined
}
