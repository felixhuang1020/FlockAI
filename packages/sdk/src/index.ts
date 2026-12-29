import {
  type AgentSettings,
  type AttachmentInfo,
  type AttachmentMime,
  acceptProposalResultSchema,
  agentDirectorySchema,
  agentMemoryListSchema,
  agentMemoryNoteSchema,
  agentProposalSchema,
  agentRecordSchema,
  agentRunAuditSchema,
  agentRunListSchema,
  agentRunSummarySchema,
  apiErrorSchema,
  attachmentInfoSchema,
  attachmentMimeSchema,
  attachmentUploadResponseSchema,
  avatarUpdateResultSchema,
  botChangeListSchema,
  botTemplateListSchema,
  type CreateBotFromTemplateInput,
  contactPageSchema,
  conversationDetailSchema,
  conversationPageSchema,
  conversationSchema,
  conversationsPath,
  createBotFromTemplateResultSchema,
  dismissProposalResultSchema,
  forwardMessagesResultSchema,
  friendPageSchema,
  type GroupSharedKind,
  groupSharedPageSchema,
  type HistoryQuery,
  historyPageSchema,
  type ModelConnectionInput,
  type ModelConnectionTestInput,
  type ModelConnectionUpdate,
  messageSchema,
  messageSearchPageSchema,
  modelConnectionDtoSchema,
  modelConnectionListSchema,
  modelConnectionTestResultSchema,
  okSchema,
  type PasswordChangeInput,
  personaHistorySchema,
  primaryEnsureResultSchema,
  reactionResultSchema,
  readResultSchema,
  revokeSessionResultSchema,
  sessionListResponseSchema,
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
    method?: "POST" | "PATCH" | "PUT" | "DELETE"
    signal?: AbortSignal
    timeoutMs?: number
  } = {},
): Promise<T> {
  return withDeadline(options.timeoutMs ?? 8_000, async (deadline) => {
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

export function listConversations(
  cursor?: string,
  signal?: AbortSignal,
  options: { archived?: boolean; offset?: number } = {},
) {
  const params = new URLSearchParams({ scope: "all" })
  if (cursor) params.set("cursor", cursor)
  if (options.archived) params.set("archived", "1")
  if (options.offset !== undefined) params.set("offset", String(options.offset))
  return request(`${conversationsPath}?${params}`, conversationPageSchema, {
    ...(signal ? { signal } : {}),
  })
}

export const updateConversationPreferences = (
  id: string,
  body: {
    pinned?: boolean
    muted?: boolean
    archived?: boolean
    markedUnread?: boolean
  },
) =>
  request(`${conversationPath(id)}/preferences`, conversationSchema, {
    method: "PATCH",
    body,
  })

export const updateGroupDetails = (
  id: string,
  body: {
    title?: string
    announcement?: string | null
    avatarAttachmentId?: string | null
    invitePolicy?: "admins" | "all"
    editInfoPolicy?: "admins" | "all"
  },
) =>
  request(conversationPath(id), conversationDetailSchema, {
    method: "PATCH",
    body,
  })

export function groupShared(
  conversationId: string,
  query: { kind: GroupSharedKind; limit?: number; cursor?: string },
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ kind: query.kind })
  if (query.limit !== undefined) params.set("limit", String(query.limit))
  if (query.cursor) params.set("cursor", query.cursor)
  return request(
    `${conversationPath(conversationId)}/shared?${params}`,
    groupSharedPageSchema,
    { signal },
  )
}

export function setMessageReaction(
  conversationId: string,
  messageId: string,
  emoji: string,
  active: boolean,
) {
  return request(
    `${messagePath(conversationId)}/${encodeURIComponent(messageId)}/reactions`,
    reactionResultSchema,
    { method: "PUT", body: { emoji, active } },
  )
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
  if (query.aroundSeq !== undefined) params.set("aroundSeq", query.aroundSeq)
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
    mentionActorIds?: string[]
    confirmedTools?: string[]
    attachmentIds?: string[]
    runMode?: "quick" | "smart"
  },
) {
  return request(messagePath(conversationId), messageSchema, { body: input })
}

export function resolveUploadMimeType(
  fileName: string,
  browserType: string,
): AttachmentMime | null {
  const normalized = browserType.split(";")[0]?.trim().toLowerCase() ?? ""
  const parsed = attachmentMimeSchema.safeParse(normalized)
  if (parsed.success) return parsed.data
  const ext = fileName.toLowerCase().split(".").pop() ?? ""
  const byExt: Record<string, AttachmentMime> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    pdf: "application/pdf",
    txt: "text/plain",
    md: "text/plain",
  }
  return byExt[ext] ?? null
}

export async function uploadAttachment(
  file: File,
  signal?: AbortSignal,
  purpose: "chat" | "avatar" = "chat",
): Promise<AttachmentInfo> {
  const contentType = resolveUploadMimeType(file.name, file.type)
  if (!contentType || file.size <= 0)
    throw new ImRequestError(400, "INVALID_ATTACHMENT_TYPE")
  const reservation = await request(
    "/api/v1/attachments/upload",
    attachmentUploadResponseSchema,
    {
      body: { fileName: file.name, contentType, sizeBytes: file.size, purpose },
      timeoutMs: 15_000,
      ...(signal ? { signal } : {}),
    },
  )
  const upload = await withDeadline(90_000, (deadline) =>
    fetch(reservation.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body: file,
      signal: signal ? AbortSignal.any([deadline, signal]) : deadline,
    }),
  ).catch((error: unknown) => {
    if (error instanceof ImRequestError) throw error
    throw new ImRequestError(502, "ATTACHMENT_UPLOAD_FAILED")
  })
  if (!upload.ok)
    throw new ImRequestError(upload.status, "ATTACHMENT_UPLOAD_FAILED")
  return request(
    `/api/v1/attachments/${encodeURIComponent(reservation.id)}/complete`,
    attachmentInfoSchema,
    { method: "POST", timeoutMs: 30_000, ...(signal ? { signal } : {}) },
  )
}

export function attachmentDownloadUrl(id: string, download = false) {
  return `/api/v1/attachments/${encodeURIComponent(id)}/download${download ? "?download=1" : ""}`
}

export {
  applyReactionEvent,
  compareSeq,
  type History,
  mergeHistory,
} from "./history"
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

export const startGroup = (
  title: string,
  peerActorIds: string[],
  agentActorIds: string[] = [],
  agentDataNoticeAccepted = false,
) =>
  request(conversationsPath, conversationSchema, {
    body: {
      type: "group",
      title,
      peerActorIds,
      ...(agentActorIds.length
        ? { agentActorIds, agentDataNoticeAccepted }
        : {}),
    },
  })

export function changeMember(
  id: string,
  actorId: string,
  action: "invite" | "remove" | "admin" | "member",
  options?: { agentDataNoticeAccepted?: boolean },
) {
  const members = `${conversationPath(id)}/members`
  if (action === "invite")
    return request(members, okSchema, {
      body: {
        actorId,
        ...(options?.agentDataNoticeAccepted
          ? { agentDataNoticeAccepted: true as const }
          : {}),
      },
    })
  const target = `${members}/${encodeURIComponent(actorId)}`
  if (action === "remove")
    return request(target, okSchema, { method: "DELETE" })
  return request(target, okSchema, { method: "PATCH", body: { role: action } })
}

export const markConversationRead = (id: string, seq: string) =>
  request(`${conversationPath(id)}/read`, readResultSchema, { body: { seq } })

export const agentDirectory = (signal?: AbortSignal) =>
  request("/api/v1/agents", agentDirectorySchema, { signal })
export function saveAgent(body: AgentSettings, id?: string) {
  return request(
    id ? `/api/v1/agents/${encodeURIComponent(id)}` : "/api/v1/agents",
    agentRecordSchema,
    { method: id ? "PATCH" : "POST", body },
  )
}
export const archiveAgent = (id: string) =>
  request(`/api/v1/agents/${encodeURIComponent(id)}`, okSchema, {
    method: "DELETE",
  })
export const listAgentRuns = (id: string, signal?: AbortSignal) =>
  request(`${conversationPath(id)}/agent-runs`, agentRunListSchema, { signal })
export const cancelAgentRun = (id: string) =>
  request(`/api/v1/agent-runs/${encodeURIComponent(id)}/cancel`, okSchema, {
    method: "POST",
  })
export const retryAgentRun = (id: string, confirmedTools?: string[]) =>
  request(
    `/api/v1/agent-runs/${encodeURIComponent(id)}/retry`,
    agentRunSummarySchema,
    { method: "POST", body: confirmedTools ? { confirmedTools } : {} },
  )
export const getAgentRunAudit = (id: string) =>
  request(
    `/api/v1/agent-runs/${encodeURIComponent(id)}/audit`,
    agentRunAuditSchema,
  )

export const recallMessage = (conversationId: string, messageId: string) =>
  request(
    `${messagePath(conversationId)}/${encodeURIComponent(messageId)}/recall`,
    messageSchema,
    { method: "POST" },
  )

export const forwardMessages = (
  targetConversationId: string,
  messageIds: string[],
) =>
  request(
    `${messagePath(targetConversationId)}/forward`,
    forwardMessagesResultSchema,
    { body: { targetConversationId, messageIds } },
  )

export function searchConversationMessages(
  conversationId: string,
  q: string,
  beforeSeq?: string,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ q })
  if (beforeSeq) params.set("beforeSeq", beforeSeq)
  return request(
    `${messagePath(conversationId)}/search?${params}`,
    messageSearchPageSchema,
    { ...(signal ? { signal } : {}) },
  )
}

export function searchAllMessages(q: string, signal?: AbortSignal) {
  return request(
    `/api/v1/search/messages?q=${encodeURIComponent(q)}`,
    messageSearchPageSchema,
    { ...(signal ? { signal } : {}) },
  )
}

export const updateUserAvatar = (attachmentId: string) =>
  request("/api/v1/me/avatar", avatarUpdateResultSchema, {
    body: { attachmentId },
  })

export const listModelConnections = (signal?: AbortSignal) =>
  request("/api/v1/model-connections", modelConnectionListSchema, {
    ...(signal ? { signal } : {}),
  })

export const createModelConnection = (body: ModelConnectionInput) =>
  request("/api/v1/model-connections", modelConnectionDtoSchema, { body })

export const updateModelConnection = (
  id: string,
  body: ModelConnectionUpdate,
) =>
  request(
    `/api/v1/model-connections/${encodeURIComponent(id)}`,
    modelConnectionDtoSchema,
    {
      method: "PATCH",
      body,
    },
  )

export const deleteModelConnection = (id: string) =>
  request(`/api/v1/model-connections/${encodeURIComponent(id)}`, okSchema, {
    method: "DELETE",
  })

export const testModelConnection = (body: ModelConnectionTestInput) =>
  request("/api/v1/model-connections/test", modelConnectionTestResultSchema, {
    body,
    timeoutMs: 30_000,
  })

export const listBotTemplates = (signal?: AbortSignal) =>
  request("/api/v1/agent-templates", botTemplateListSchema, {
    ...(signal ? { signal } : {}),
  })

export const createBotFromTemplate = (body: CreateBotFromTemplateInput) =>
  request(
    "/api/v1/agent-templates/from-template",
    createBotFromTemplateResultSchema,
    { body, timeoutMs: 20_000 },
  )

export const listAccountSessions = async (signal?: AbortSignal) =>
  (
    await request(
      "/api/v1/me/security/sessions",
      sessionListResponseSchema,
      signal ? { signal } : {},
    )
  ).items

export const changeAccountPassword = (body: PasswordChangeInput) =>
  request("/api/v1/me/security/password", okSchema, {
    method: "POST",
    body,
    timeoutMs: 15_000,
  })

export const revokeAccountSession = (sessionId: string) =>
  request(
    `/api/v1/me/security/sessions/${encodeURIComponent(sessionId)}/revoke`,
    revokeSessionResultSchema,
    { method: "POST" },
  )

export const revokeOtherAccountSessions = () =>
  request("/api/v1/me/security/sessions/revoke-others", okSchema, {
    method: "POST",
  })

export const ensurePrimaryAgent = () =>
  request("/api/v1/agents/primary/ensure", primaryEnsureResultSchema, {
    method: "POST",
    timeoutMs: 15_000,
  })

export const enableAgent = (id: string) =>
  request(
    `/api/v1/agents/${encodeURIComponent(id)}/enable`,
    agentRecordSchema,
    { method: "POST" },
  )

export const getAgentProposal = (id: string, signal?: AbortSignal) =>
  request(
    `/api/v1/agent-proposals/${encodeURIComponent(id)}`,
    agentProposalSchema,
    signal ? { signal } : {},
  )

export const acceptAgentProposal = (
  id: string,
  options?: { toolNames?: string[] },
) =>
  request(
    `/api/v1/agent-proposals/${encodeURIComponent(id)}/accept`,
    acceptProposalResultSchema,
    {
      method: "POST",
      timeoutMs: 20_000,
      ...(options?.toolNames ? { body: { toolNames: options.toolNames } } : {}),
    },
  )

export const dismissAgentProposal = (id: string) =>
  request(
    `/api/v1/agent-proposals/${encodeURIComponent(id)}/dismiss`,
    dismissProposalResultSchema,
    { method: "POST", timeoutMs: 15_000 },
  )

const agentMemoryPath = (id: string) =>
  `/api/v1/agents/${encodeURIComponent(id)}/memory`
export const getAgentMemory = (id: string, signal?: AbortSignal) =>
  request(agentMemoryPath(id), agentMemoryListSchema, { signal })
export const setAgentMemoryEnabled = (id: string, enabled: boolean) =>
  request(agentMemoryPath(id), okSchema, { method: "PATCH", body: { enabled } })
export const saveAgentMemoryNote = (
  id: string,
  text: string,
  noteId?: string,
) =>
  request(
    `${agentMemoryPath(id)}/notes${noteId ? `/${encodeURIComponent(noteId)}` : ""}`,
    agentMemoryNoteSchema,
    { method: noteId ? "PATCH" : "POST", body: { text } },
  )
export const deleteAgentMemoryNote = (id: string, noteId: string) =>
  request(
    `${agentMemoryPath(id)}/notes/${encodeURIComponent(noteId)}`,
    okSchema,
    { method: "DELETE" },
  )

const botPath = (id: string) => `/api/v1/agents/${encodeURIComponent(id)}`
export const getBotChanges = (id: string, signal?: AbortSignal) =>
  request(`${botPath(id)}/change-proposals`, botChangeListSchema, { signal })
export const decideBotChange = (
  id: string,
  proposalId: string,
  action: "accept" | "dismiss",
) =>
  request(
    `${botPath(id)}/change-proposals/${encodeURIComponent(proposalId)}/${action}`,
    okSchema,
    { method: "POST", body: {} },
  )
export const getPersonaHistory = (id: string, signal?: AbortSignal) =>
  request(`${botPath(id)}/persona-history`, personaHistorySchema, { signal })
export const rollbackPersona = (id: string, versionId: string) =>
  request(
    `${botPath(id)}/persona-history/${encodeURIComponent(versionId)}/rollback`,
    okSchema,
    { method: "POST", body: {} },
  )
