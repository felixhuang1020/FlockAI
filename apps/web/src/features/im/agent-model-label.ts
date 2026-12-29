import type { AgentModel, ModelConnectionDto } from "@flockai/protocol"
import { zhCN } from "../../lib/i18n/zh-cn"

type CatalogModel = AgentModel

/**
 * A bot can only run when its model still resolves to something usable:
 * either one of the owner's enabled model connections, or an entry of the
 * server model catalog. The placeholder used for "no model configured yet"
 * is deliberately absent from both, so it degrades instead of failing.
 */
export function isAgentModelUsable(
  model: AgentModel | undefined,
  models: readonly CatalogModel[],
  connections: readonly ModelConnectionDto[],
): boolean {
  if (!model) return false
  if ("modelConnectionId" in model && model.modelConnectionId)
    return connections.some(
      (connection) =>
        connection.id === model.modelConnectionId && connection.enabled,
    )
  return models.some(
    (entry) => entry.provider === model.provider && entry.model === model.model,
  )
}

export function modelDisplayLabel(
  model: AgentModel,
  connections: readonly ModelConnectionDto[],
): string {
  if (
    model.provider !== "mock" &&
    "modelConnectionId" in model &&
    model.modelConnectionId
  ) {
    const connection = connections.find(
      (item) => item.id === model.modelConnectionId,
    )
    if (connection) return `${connection.label} · ${model.model}`
    return model.model
  }
  if (model.provider === "mock") return zhCN.templates.mockModelLabel
  return `${platformProviderLabel(model.provider)} · ${model.model}`
}

export function platformProviderLabel(provider: string): string {
  if (provider === "openai") return zhCN.models.providerOpenai
  if (provider === "anthropic") return zhCN.models.providerAnthropic
  if (provider === "openai-compatible") return zhCN.models.providerCompatible
  return provider
}

export function defaultModelSelectValue(
  models: readonly CatalogModel[],
  connections: readonly ModelConnectionDto[],
): string {
  if (models.length > 0) return "0"
  const first = connections.find((item) => item.enabled)
  return first ? `conn:${first.id}` : ""
}

export function agentModelSelectValue(
  model: AgentModel | undefined,
  models: readonly CatalogModel[],
): string {
  if (!model || model.provider === "mock") {
    if (model?.provider === "mock") {
      const idx = models.findIndex((m) => m.provider === "mock")
      return idx >= 0 ? String(idx) : defaultModelSelectValue(models, [])
    }
    return ""
  }
  if ("modelConnectionId" in model && model.modelConnectionId)
    return `conn:${model.modelConnectionId}`
  const idx = models.findIndex(
    (item) => item.provider === model.provider && item.model === model.model,
  )
  return idx >= 0 ? String(idx) : ""
}

export function modelFromSelectValue(
  value: string,
  models: readonly CatalogModel[],
  connections: readonly ModelConnectionDto[],
): AgentModel | undefined {
  if (value.startsWith("conn:")) {
    const conn = connections.find(
      (item) => item.id === value.slice(5) && item.enabled,
    )
    if (!conn) return undefined
    return {
      provider: conn.provider,
      model: conn.defaultModel,
      modelConnectionId: conn.id,
      apiProtocol: conn.apiProtocol,
    }
  }
  const index = Number(value)
  if (!Number.isInteger(index) || index < 0) return undefined
  return models[index]
}
