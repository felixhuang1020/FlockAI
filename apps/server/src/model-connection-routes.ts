import { ModelConnectionTestError, testModelConnection } from "@flockai/agent"
import {
  createModelConnectionStore,
  type Database,
  ModelConnectionStoreError,
} from "@flockai/database"
import {
  conversationIdSchema,
  modelConnectionDtoSchema,
  modelConnectionInputSchema,
  modelConnectionListSchema,
  modelConnectionTestInputSchema,
  modelConnectionTestResultSchema,
  modelConnectionUpdateSchema,
  protocolAllowedForProvider,
} from "@flockai/protocol"
import {
  BaseUrlGuardError,
  SecretBoxError,
  masterSecretFromEnv,
  validateModelBaseUrl,
} from "@flockai/shared/server-security"
import type { Context, Hono, MiddlewareHandler } from "hono"
import type { z } from "zod"
import { failure, type IdentityEnv, readJson } from "./identity-routes"

export interface ModelConnectionRouteOptions {
  masterSecret?: string
  allowPrivateBaseUrl?: boolean
}

const idParam = zUuidParam()

function zUuidParam() {
  return (raw: string | undefined) => conversationIdSchema.safeParse(raw)
}

function statusForCode(code: string): 400 | 404 | 409 | 503 {
  if (code === "MODEL_CONNECTION_NOT_FOUND") return 404
  if (code === "MODEL_CONNECTION_IN_USE" || code === "MODEL_CONNECTION_LIMIT")
    return 409
  if (
    code === "MODEL_CREDENTIALS_SECRET_MISSING" ||
    code === "MODEL_ENDPOINT_UNREACHABLE" ||
    code === "MODEL_QUOTA_EXCEEDED" ||
    code === "MODEL_TEST_FAILED" ||
    code === "MODEL_CONNECTION_UNAVAILABLE" ||
    code === "MODEL_SECRET_DECRYPT_FAILED"
  )
    return 503
  return 400
}

export function mountModelConnectionRoutes(
  app: Hono<IdentityEnv>,
  db: Database,
  identity: MiddlewareHandler<IdentityEnv>,
  write: readonly [
    MiddlewareHandler<IdentityEnv>,
    MiddlewareHandler<IdentityEnv>,
    MiddlewareHandler<IdentityEnv>,
    MiddlewareHandler<IdentityEnv>,
  ],
  options: ModelConnectionRouteOptions = {},
) {
  const store = createModelConnectionStore(db)
  const userId = (c: Context<IdentityEnv>) => c.get("identity").user.id
  const masterSecret = () =>
    options.masterSecret ?? masterSecretFromEnv(process.env)
  const allowPrivate = () =>
    options.allowPrivateBaseUrl ??
    process.env.MODEL_ALLOW_PRIVATE_BASE_URL === "true"

  const writeError = (
    c: Context<IdentityEnv>,
    code: string,
    message = "Model connection request failed",
  ) => failure(c, code, message, statusForCode(code))

  async function handleTest(
    c: Context<IdentityEnv>,
    input: z.infer<typeof modelConnectionTestInputSchema>,
  ) {
    let apiKey = input.apiKey
    try {
      if (!apiKey && input.connectionId)
        apiKey = await store.decryptKeyForOwner(
          userId(c),
          input.connectionId,
          masterSecret(),
        )
      if (!apiKey)
        return failure(c, "INVALID_INPUT", "API key is required", 400)
      const result = await testModelConnection({
        provider: input.provider,
        apiProtocol: input.apiProtocol,
        baseUrl: input.baseUrl,
        apiKey,
        model: input.defaultModel,
        allowPrivateBaseUrl: allowPrivate(),
      })
      return c.json(modelConnectionTestResultSchema.parse(result))
    } catch (error) {
      if (error instanceof BaseUrlGuardError) return writeError(c, error.code)
      if (error instanceof ModelConnectionTestError)
        return writeError(c, error.code)
      if (error instanceof ModelConnectionStoreError)
        return writeError(c, error.code)
      if (error instanceof SecretBoxError) return writeError(c, error.code)
      return writeError(c, "MODEL_ENDPOINT_UNREACHABLE")
    }
  }

  app.get("/api/v1/model-connections", identity, async (c) =>
    c.json(
      modelConnectionListSchema.parse({ items: await store.list(userId(c)) }),
    ),
  )

  app.post("/api/v1/model-connections/test", ...write, async (c) => {
    const parsed = modelConnectionTestInputSchema.safeParse(await readJson(c))
    if (!parsed.success)
      return failure(c, "INVALID_INPUT", "Invalid connection test input", 400)
    return handleTest(c, parsed.data)
  })

  app.post("/api/v1/model-connections", ...write, async (c) => {
    const parsed = modelConnectionInputSchema.safeParse(await readJson(c))
    if (!parsed.success)
      return failure(c, "INVALID_INPUT", "Invalid connection input", 400)
    const secret = masterSecret()
    if (!secret || secret.length < 16)
      return writeError(c, "MODEL_CREDENTIALS_SECRET_MISSING")
    try {
      const baseUrl = await validateModelBaseUrl(parsed.data.baseUrl, {
        allowPrivate: allowPrivate(),
      })
      const result = await store.create(userId(c), parsed.data, secret, baseUrl)
      if (!result.ok) return writeError(c, result.code)
      return c.json(modelConnectionDtoSchema.parse(result.item), 201)
    } catch (error) {
      if (error instanceof BaseUrlGuardError || error instanceof SecretBoxError)
        return writeError(c, error.code)
      return failure(c, "INTERNAL_ERROR", "Request failed", 503)
    }
  })

  app.patch("/api/v1/model-connections/:id", ...write, async (c) => {
    const key = idParam(c.req.param("id"))
    const parsed = modelConnectionUpdateSchema.safeParse(await readJson(c))
    if (!key.success || !parsed.success)
      return failure(c, "INVALID_INPUT", "Invalid connection update", 400)
    const existing = await store.getOwned(userId(c), key.data)
    if (!existing)
      return failure(c, "MODEL_CONNECTION_NOT_FOUND", "Not found", 404)
    if (
      parsed.data.apiProtocol &&
      !protocolAllowedForProvider(existing.provider, parsed.data.apiProtocol)
    )
      return writeError(c, "MODEL_UNSUPPORTED_PROTOCOL")
    const secret = masterSecret()
    if (parsed.data.apiKey !== undefined && (!secret || secret.length < 16))
      return writeError(c, "MODEL_CREDENTIALS_SECRET_MISSING")
    try {
      const baseUrl = parsed.data.baseUrl
        ? await validateModelBaseUrl(parsed.data.baseUrl, {
            allowPrivate: allowPrivate(),
          })
        : undefined
      const result = await store.update(
        userId(c),
        key.data,
        parsed.data,
        secret ?? "",
        baseUrl,
      )
      if (!result)
        return failure(c, "MODEL_CONNECTION_NOT_FOUND", "Not found", 404)
      if (!result.ok) return writeError(c, result.code)
      return c.json(modelConnectionDtoSchema.parse(result.item))
    } catch (error) {
      if (error instanceof BaseUrlGuardError || error instanceof SecretBoxError)
        return writeError(c, error.code)
      return failure(c, "INTERNAL_ERROR", "Request failed", 503)
    }
  })

  app.delete("/api/v1/model-connections/:id", ...write, async (c) => {
    const key = idParam(c.req.param("id"))
    if (!key.success) return failure(c, "INVALID_INPUT", "Invalid id", 400)
    const result = await store.remove(userId(c), key.data)
    if (!result)
      return failure(c, "MODEL_CONNECTION_NOT_FOUND", "Not found", 404)
    if (!result.ok) return writeError(c, result.code)
    return c.json({ ok: true })
  })
}
