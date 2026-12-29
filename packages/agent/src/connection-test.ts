import {
  guardedFetch,
  validateModelBaseUrl,
} from "@flockai/shared/server-security"
import { buildProtocolModel, probeLanguageModel } from "./model-factory"

export class ModelConnectionTestError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

function statusOf(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined
  const value = (error as { statusCode?: unknown }).statusCode
  return typeof value === "number" ? value : undefined
}

function classifyStatus(status: number | undefined, fallback: string): string {
  if (status === 401 || status === 403) return "MODEL_KEY_INVALID"
  if (status === 404) return "MODEL_NOT_FOUND"
  if (status === 429) return "MODEL_QUOTA_EXCEEDED"
  return fallback
}

export interface ModelConnectionTestOptions {
  provider: string
  apiProtocol: "openai-responses" | "openai-chat" | "anthropic-messages"
  baseUrl: string
  apiKey: string
  model: string
  allowPrivateBaseUrl: boolean
}

export async function testModelConnection(
  options: ModelConnectionTestOptions,
): Promise<{ ok: true; method: "models" | "probe"; models: string[] }> {
  const baseUrl = await validateModelBaseUrl(options.baseUrl, {
    allowPrivate: options.allowPrivateBaseUrl,
  })

  const headers: Record<string, string> =
    options.apiProtocol === "anthropic-messages"
      ? {
          "x-api-key": options.apiKey,
          "anthropic-version": "2023-06-01",
        }
      : { Authorization: `Bearer ${options.apiKey}` }

  let listStatus: number | undefined
  let listNetworkFailed = false
  try {
    const response = await guardedFetch(`${baseUrl}/models`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(10_000),
    })
    listStatus = response.status
    if (response.ok) {
      const body: unknown = await response.json().catch(() => undefined)
      if (
        body &&
        typeof body === "object" &&
        Array.isArray((body as { data?: unknown }).data)
      ) {
        const models = (body as { data: unknown[] }).data
          .map((item) =>
            item &&
            typeof item === "object" &&
            typeof (item as { id?: unknown }).id === "string"
              ? (item as { id: string }).id
              : undefined,
          )
          .filter((id): id is string => !!id && id.length <= 120)
          .slice(0, 200)
        return { ok: true as const, method: "models" as const, models }
      }
      return { ok: true as const, method: "models" as const, models: [] }
    }
    if (listStatus === 401 || listStatus === 403 || listStatus === 429)
      throw new ModelConnectionTestError(
        classifyStatus(listStatus, "MODEL_TEST_FAILED"),
      )
  } catch (error) {
    if (error instanceof ModelConnectionTestError) throw error
    if (listStatus === undefined) listNetworkFailed = true
  }

  const model = buildProtocolModel({
    provider: options.provider,
    model: options.model,
    apiProtocol: options.apiProtocol,
    apiKey: options.apiKey,
    baseURL: baseUrl,
  })
  try {
    await probeLanguageModel(model, AbortSignal.timeout(15_000))
    return { ok: true as const, method: "probe" as const, models: [] }
  } catch (error) {
    const status = statusOf(error)
    throw new ModelConnectionTestError(
      classifyStatus(
        status,
        listNetworkFailed || (!status && listStatus && listStatus >= 500)
          ? "MODEL_ENDPOINT_UNREACHABLE"
          : "MODEL_TEST_FAILED",
      ),
    )
  }
}
