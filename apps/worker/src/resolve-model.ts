import {
  AgentExecutionError,
  buildProtocolModel,
  defaultProtocolForProvider,
  type ModelResolver,
} from "@flockai/agent"
import { createModelConnectionStore, type Database } from "@flockai/database"
import { type ApiProtocol, platformModelCatalogSchema } from "@flockai/protocol"
import { validateModelBaseUrl } from "@flockai/shared/server-security"

function parseCatalog(env: Record<string, string | undefined>) {
  return platformModelCatalogSchema
    .max(32)
    .parse(JSON.parse(env.AGENT_MODELS ?? "[]"))
    .filter((entry) => entry.provider !== "mock" || env.NODE_ENV === "test")
}

export function createWorkerModelResolver(options: {
  db: Database
  env: Record<string, string | undefined>
  masterSecret?: string
  allowPrivateBaseUrl: boolean
}): ModelResolver {
  const store = createModelConnectionStore(options.db)
  const catalog = parseCatalog(options.env)

  return async (selection, context) => {
    if (selection.provider === "mock") {
      throw new AgentExecutionError("MODEL_CONNECTION_UNAVAILABLE")
    }

    if ("modelConnectionId" in selection && selection.modelConnectionId) {
      if (!context?.agentId)
        throw new AgentExecutionError("MODEL_CONNECTION_UNAVAILABLE")
      const resolved = await store
        .loadDecryptedForAgent(
          context.agentId,
          selection.modelConnectionId,
          options.masterSecret,
        )
        .catch(() => {
          throw new AgentExecutionError("MODEL_CONNECTION_UNAVAILABLE")
        })
      let safeBaseUrl: string
      try {
        safeBaseUrl = await validateModelBaseUrl(resolved.baseUrl, {
          allowPrivate: options.allowPrivateBaseUrl,
        })
      } catch {
        throw new AgentExecutionError("MODEL_CONNECTION_UNAVAILABLE")
      }
      return buildProtocolModel({
        provider: resolved.provider,
        model: selection.model,
        apiProtocol: resolved.apiProtocol as ApiProtocol,
        apiKey: resolved.apiKey,
        baseURL: safeBaseUrl,
      })
    }

    const catalogEntry = catalog.find(
      (entry) =>
        entry.provider === selection.provider &&
        entry.model === selection.model,
    )
    let apiKey: string | undefined
    let baseUrl: string | undefined
    let catalogProtocol: ApiProtocol | undefined
    if (catalogEntry && catalogEntry.provider !== "mock") {
      baseUrl = catalogEntry.baseUrl
      catalogProtocol = catalogEntry.apiProtocol
    }
    if (selection.provider === "anthropic")
      apiKey = options.env.ANTHROPIC_API_KEY
    else if (selection.provider === "openai-compatible")
      apiKey =
        options.env.OPENAI_COMPATIBLE_API_KEY ?? options.env.OPENAI_API_KEY
    else apiKey = options.env.OPENAI_API_KEY

    if (!apiKey) throw new AgentExecutionError("MODEL_FAILED")
    const apiProtocol =
      selection.apiProtocol ??
      catalogProtocol ??
      defaultProtocolForProvider(selection.provider)
    if (baseUrl) {
      try {
        baseUrl = await validateModelBaseUrl(baseUrl, {
          allowPrivate: options.allowPrivateBaseUrl,
        })
      } catch {
        throw new AgentExecutionError("MODEL_FAILED")
      }
    }
    return buildProtocolModel({
      provider: selection.provider,
      model: selection.model,
      apiProtocol,
      apiKey,
      ...(baseUrl ? { baseURL: baseUrl } : {}),
    })
  }
}
