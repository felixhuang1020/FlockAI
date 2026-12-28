import {
  apiErrorSchema,
  conversationPageSchema,
  conversationSchema,
  conversationsPath,
  type HistoryQuery,
  historyPageSchema,
  messageSchema,
} from "@flockai/protocol"
import { withDeadline } from "@flockai/shared"

export class ImRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super("Conversation request failed")
  }
}

async function request<T>(
  path: string,
  schema: { parse(data: unknown): T },
  options: {
    body?: object
    signal?: AbortSignal
  } = {},
): Promise<T> {
  return withDeadline(8_000, async (deadline) => {
    const { body, signal } = options
    const response = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: signal ? AbortSignal.any([deadline, signal]) : deadline,
    })
    const data: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const error = apiErrorSchema.safeParse(data)
      throw new ImRequestError(
        response.status,
        error.success ? error.data.code : undefined,
      )
    }
    return schema.parse(data)
  })
}

export function listConversations(afterId?: string, signal?: AbortSignal) {
  const query = afterId ? `?afterId=${encodeURIComponent(afterId)}` : ""
  return request(`${conversationsPath}${query}`, conversationPageSchema, {
    signal,
  })
}

export function startDirect(peerActorId: string) {
  return request(conversationsPath, conversationSchema, {
    body: { peerActorId },
  })
}

function messagePath(conversationId: string) {
  return `${conversationsPath}/${encodeURIComponent(conversationId)}/messages`
}

export function messageHistory(
  conversationId: string,
  query: HistoryQuery = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams()
  if (query.afterSeq !== undefined) params.set("afterSeq", query.afterSeq)
  if (query.beforeSeq !== undefined) params.set("beforeSeq", query.beforeSeq)
  if (query.limit !== undefined) params.set("limit", String(query.limit))
  const search = params.size ? `?${params}` : ""
  return request(`${messagePath(conversationId)}${search}`, historyPageSchema, {
    signal,
  })
}

export function sendMessage(
  conversationId: string,
  input: { clientMessageId: string; text: string },
) {
  return request(messagePath(conversationId), messageSchema, { body: input })
}

export { compareSeq, type History, mergeHistory } from "./history"
export { type ConnectionStatus, connectIm, imSocketUrl } from "./socket"
