import {
  apiErrorSchema,
  contactPageSchema,
  conversationDetailSchema,
  conversationPageSchema,
  conversationSchema,
  conversationsPath,
  friendPageSchema,
  type HistoryQuery,
  historyPageSchema,
  messageSchema,
  okSchema,
  readResultSchema,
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
    method?: "POST" | "PATCH" | "DELETE"
    signal?: AbortSignal
  } = {},
): Promise<T> {
  return withDeadline(8_000, async (deadline) => {
    const { body, signal } = options
    const response = await fetch(path, {
      method: options.method ?? (body ? "POST" : "GET"),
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

export function listConversations(cursor?: string, signal?: AbortSignal) {
  const query = cursor
    ? `?scope=all&cursor=${encodeURIComponent(cursor)}`
    : "?scope=all"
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
  input: {
    clientMessageId: string
    text: string
    format?: "markdown" | "plain"
    replyToMessageId?: string
  },
) {
  return request(messagePath(conversationId), messageSchema, { body: input })
}

export { compareSeq, type History, mergeHistory } from "./history"
export { type ConnectionStatus, connectIm, imSocketUrl } from "./socket"

const conversationPath = (id: string) =>
  `${conversationsPath}/${encodeURIComponent(id)}`
const friendPath = "/api/v1/friendships"

export const getConversation = (id: string, signal?: AbortSignal) =>
  request(conversationPath(id), conversationDetailSchema, { signal })

export const findContacts = (query: string, signal?: AbortSignal) =>
  request(
    `/api/v1/users?query=${encodeURIComponent(query)}`,
    contactPageSchema,
    { signal },
  )

export const listFriends = (afterId?: string, signal?: AbortSignal) =>
  request(
    afterId
      ? `${friendPath}?afterId=${encodeURIComponent(afterId)}`
      : friendPath,
    friendPageSchema,
    { signal },
  )

export const addFriend = (actorId: string) =>
  request(friendPath, okSchema, { body: { actorId } })

export const respondToFriend = (id: string, status: "accepted" | "rejected") =>
  request(`${friendPath}/${encodeURIComponent(id)}`, okSchema, {
    method: "PATCH",
    body: { status },
  })

export const startGroup = (title: string, peerActorIds: string[]) =>
  request(conversationsPath, conversationSchema, {
    body: { type: "group", title, peerActorIds },
  })

export function changeMember(
  id: string,
  actorId: string,
  action: "invite" | "remove" | "admin" | "member",
) {
  const members = `${conversationPath(id)}/members`
  if (action === "invite")
    return request(members, okSchema, { body: { actorId } })
  const target = `${members}/${encodeURIComponent(actorId)}`
  if (action === "remove")
    return request(target, okSchema, { method: "DELETE" })
  return request(target, okSchema, { method: "PATCH", body: { role: action } })
}

export const markConversationRead = (id: string, seq: string) =>
  request(`${conversationPath(id)}/read`, readResultSchema, { body: { seq } })
