import { createAnthropic } from "@ai-sdk/anthropic"
import { createOpenAI } from "@ai-sdk/openai"
import type { ApiProtocol } from "@flockai/protocol"
import { guardedFetch } from "@flockai/shared/server-security"
import { generateText, type LanguageModel } from "ai"

type ResolvedLanguageModel = Exclude<LanguageModel, string>

type ProviderFetch = NonNullable<
  NonNullable<Parameters<typeof createOpenAI>[0]>["fetch"]
>

function asProviderFetch(
  fetchImpl: (
    input: string | URL | Request,
    init?: RequestInit,
  ) => Promise<Response>,
): ProviderFetch {
  return fetchImpl as unknown as ProviderFetch
}

export interface ProtocolModelOptions {
  provider: string
  model: string
  apiProtocol?: ApiProtocol
  apiKey: string
  baseURL?: string
}

export function defaultProtocolForProvider(provider: string): ApiProtocol {
  return provider === "anthropic" ? "anthropic-messages" : "openai-responses"
}

export function protocolCompatible(
  provider: string,
  protocol: ApiProtocol,
): boolean {
  if (provider === "anthropic") return protocol === "anthropic-messages"
  if (provider === "openai" || provider === "openai-compatible")
    return protocol === "openai-responses" || protocol === "openai-chat"
  return false
}

export function buildProtocolModel(
  input: ProtocolModelOptions,
  fetchImpl: typeof guardedFetch = guardedFetch,
): ResolvedLanguageModel {
  const protocol =
    input.apiProtocol ?? defaultProtocolForProvider(input.provider)
  if (!protocolCompatible(input.provider, protocol))
    throw new Error("Model protocol does not match provider")
  const baseURL = input.baseURL?.replace(/\/+$/, "")

  if (protocol === "anthropic-messages") {
    const anthropic = createAnthropic({
      apiKey: input.apiKey,
      ...(baseURL ? { baseURL } : {}),
      fetch: asProviderFetch(fetchImpl),
    })
    return anthropic.messages(input.model)
  }

  const openai = createOpenAI({
    apiKey: input.apiKey,
    ...(baseURL ? { baseURL } : {}),
    fetch: asProviderFetch(fetchImpl),
  })
  return protocol === "openai-chat"
    ? openai.chat(input.model)
    : openai.responses(input.model)
}

export async function probeLanguageModel(
  model: LanguageModel,
  signal?: AbortSignal,
): Promise<void> {
  await generateText({
    model,
    prompt: "ping",
    maxOutputTokens: 16,
    maxRetries: 0,
    ...(signal ? { abortSignal: signal } : {}),
  })
}
