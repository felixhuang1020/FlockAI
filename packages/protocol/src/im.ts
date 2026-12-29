import { z } from "zod"
import {
  agentPeerSchema,
  agentRunModeSchema,
  agentRunSummarySchema,
  toolNameSchema,
} from "./agent"

export const conversationsPath = "/api/v1/conversations"
export const imSocketPath = "/api/v1/ws"

const id = z.uuid().toLowerCase()
export const sequenceSchema = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,18})$/)
  .refine((value) => value.length < 19 || value <= "9223372036854775807")
const seq = sequenceSchema
const timestamp = z.iso.datetime()
const pageSize = z.coerce.number().int().positive().max(100).optional()

export const conversationIdSchema = id
export const groupInputSchema = z
  .strictObject({
    type: z.literal("group"),
    title: z.string().trim().min(1).max(80),
    peerActorIds: z.array(id).max(63).default([]),
    agentActorIds: z.array(id).max(16).optional(),
    agentDataNoticeAccepted: z.literal(true).optional(),
  })
  .refine(
    (value) =>
      !value.agentActorIds?.length || value.agentDataNoticeAccepted === true,
  )
export const inviteMemberSchema = z.strictObject({
  actorId: id,
  agentDataNoticeAccepted: z.literal(true).optional(),
})
export const roleUpdateSchema = z.strictObject({
  role: z.enum(["admin", "member"]),
})
export const readInputSchema = z.strictObject({ seq })
export const readResultSchema = z.object({ lastReadSeq: seq })
export const contactSchema = z.object({
  actorId: id,
  name: z.string().min(1).max(80),
  image: z.string().nullable().optional(),
})
export const contactQuerySchema = z.strictObject({
  query: z.string().trim().min(2).max(80),
  limit: z.coerce.number().int().min(1).max(30).optional(),
})
export const contactPageSchema = z.object({ items: z.array(contactSchema) })
export const friendInputSchema = z.strictObject({ actorId: id })
export const friendResponseSchema = z.strictObject({
  status: z.enum(["accepted", "rejected"]),
})
export const friendListQuerySchema = z.strictObject({
  afterId: id.optional(),
  limit: pageSize,
})
export const friendSchema = z.object({
  id,
  requestedBy: id,
  status: z.enum(["pending", "accepted", "rejected"]),
  peer: contactSchema,
})
export const friendPageSchema = z.object({
  items: z.array(friendSchema),
  nextCursor: id.nullable(),
})
export const okSchema = z.object({ ok: z.literal(true) })
export const directInputSchema = z.strictObject({ peerActorId: id })
export const conversationListQuerySchema = z
  .strictObject({
    afterId: id.optional(),
    scope: z.literal("all").optional(),
    cursor: z
      .string()
      .max(80)
      .refine((value) => {
        const [activity, key, ...extra] = value.split("~")
        return (
          !extra.length &&
          timestamp.safeParse(activity).success &&
          id.safeParse(key).success
        )
      })
      .optional(),
    limit: pageSize,
    archived: z.literal("1").optional(),
    offset: z.coerce.number().int().min(0).max(5000).optional(),
  })
  .refine(
    (value) =>
      !(value.cursor && value.afterId) &&
      !(value.offset !== undefined && (value.cursor || value.afterId)),
  )

export const historyQuerySchema = z
  .strictObject({
    beforeSeq: seq.optional(),
    afterSeq: seq.optional(),
    aroundSeq: seq.optional(),
    limit: pageSize,
  })
  .refine(
    (value) =>
      [value.beforeSeq, value.afterSeq, value.aroundSeq].filter(
        (item) => item !== undefined,
      ).length <= 1,
  )

export const attachmentMimeTypes = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
] as const
export const attachmentMimeSchema = z.enum(attachmentMimeTypes)
export type AttachmentMime = (typeof attachmentMimeTypes)[number]
export const maxAttachmentCountPerMessage = 4
export const defaultAttachmentMaxBytes = 10 * 1024 * 1024

export const attachmentInfoSchema = z.object({
  id,
  fileName: z.string().min(1).max(200),
  mimeType: attachmentMimeSchema,
  sizeBytes: z.number().int().positive(),
  kind: z.enum(["image", "file"]),
})
export type AttachmentInfo = z.infer<typeof attachmentInfoSchema>

export const attachmentUploadInputSchema = z.strictObject({
  fileName: z.string().trim().min(1).max(200),
  contentType: attachmentMimeSchema,
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(50 * 1024 * 1024),
  purpose: z.enum(["chat", "avatar"]).optional(),
})
export const attachmentUploadResponseSchema = z.object({
  id,
  uploadUrl: z.url(),
  expiresAt: timestamp,
  maxSizeBytes: z.number().int().positive(),
})

export const sendMessageSchema = z
  .strictObject({
    clientMessageId: id,
    text: z.string().trim().max(4_000),
    format: z.enum(["plain", "markdown"]).optional(),
    replyToMessageId: id.optional(),
    mentionActorIds: z.array(id).max(16).optional(),
    confirmedTools: z.array(toolNameSchema).max(16).optional(),
    runMode: agentRunModeSchema.optional(),
    attachmentIds: z.array(id).max(10).optional(),
  })
  .refine(
    (value) => value.text.length > 0 || (value.attachmentIds?.length ?? 0) > 0,
  )

export const lastMessagePreviewSchema = z.object({
  seq,
  kind: z.enum(["text", "image", "file"]),
  preview: z.string().max(200),
  senderActorId: id,
  senderName: z.string().nullable().optional(),
  createdAt: timestamp,
})
export type LastMessagePreview = z.infer<typeof lastMessagePreviewSchema>

const conversationBase = z.object({
  id,
  unreadCount: z.number().int().nonnegative().optional(),
  lastActivityAt: timestamp.optional(),
  pinned: z.boolean().optional(),
  muted: z.boolean().optional(),
  archived: z.boolean().optional(),
  markedUnread: z.boolean().optional(),
  unreadMention: z.boolean().optional(),
  lastMessage: lastMessagePreviewSchema.nullable().optional(),
})

export const groupPermissionPolicySchema = z.enum(["admins", "all"])
export type GroupPermissionPolicy = z.infer<typeof groupPermissionPolicySchema>

export const conversationSchema = z.discriminatedUnion("type", [
  conversationBase.extend({
    type: z.literal("direct"),
    peer: contactSchema.extend({ agent: agentPeerSchema.optional() }),
  }),
  conversationBase.extend({
    type: z.literal("group"),
    title: z.string().min(1).max(80),
    announcement: z.string().max(500).nullable().optional(),
    avatarAttachmentId: id.nullable().optional(),
    invitePolicy: groupPermissionPolicySchema.optional(),
    editInfoPolicy: groupPermissionPolicySchema.optional(),
    previewNames: z.array(z.string().min(1).max(80)).max(4).optional(),
    agentCount: z.number().int().positive().optional(),
  }),
])
export const conversationDetailSchema = z.object({
  conversation: conversationSchema,
  members: z.array(
    contactSchema.extend({
      role: z.enum(["owner", "admin", "member"]),
      lastReadSeq: seq,
      visibleAfterSeq: seq,
      agent: agentPeerSchema.optional(),
    }),
  ),
  membershipVersion: z.number().int().positive(),
  visibleAfterSeq: seq,
})
export const replySchema = z.discriminatedUnion("visible", [
  z.object({ visible: z.literal(true), id, excerpt: z.string() }),
  z.object({ visible: z.literal(false) }),
])

const textPartSchema = z.object({ type: z.literal("text"), text: z.string() })
const attachmentPartSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("image"), attachmentId: id }),
  z.object({ type: z.literal("file"), attachmentId: id }),
])

export const reactionSummarySchema = z.object({
  emoji: z.string().min(1).max(16),
  count: z.number().int().positive(),
  reactedByMe: z.boolean(),
})
export type ReactionSummary = z.infer<typeof reactionSummarySchema>

export const groupNoticeSchema = z.object({
  id,
  boundarySeq: seq,
  text: z.string().min(1).max(300),
  createdAt: timestamp,
})
export type GroupNotice = z.infer<typeof groupNoticeSchema>

export const messageSchema = z.object({
  id,
  conversationId: id,
  senderActorId: id,
  clientMessageId: id,
  seq,
  parts: z.tuple([textPartSchema]).rest(attachmentPartSchema),
  attachments: z.array(attachmentInfoSchema).optional(),
  status: z.enum(["completed", "recalled"]),
  forwarded: z.boolean().optional(),
  reactions: z.array(reactionSummarySchema).optional(),
  createdAt: timestamp,
  format: z.enum(["plain", "markdown"]).optional(),
  reply: replySchema.optional(),
  mentionActorIds: z.array(id).max(16).optional(),
})

export const conversationPageSchema = z.object({
  items: z.array(conversationSchema),
  nextCursor: z.string().nullable(),
  nextOffset: z.number().int().nonnegative().nullable().optional(),
})
export const historyPageSchema = z.object({
  items: z.array(messageSchema),
  hasMore: z.boolean(),
  notices: z.array(groupNoticeSchema).optional(),
  visibleAfterSeq: seq.optional(),
  membershipVersion: z.number().int().positive().optional(),
})

export const conversationPreferencesInputSchema = z
  .strictObject({
    pinned: z.boolean().optional(),
    muted: z.boolean().optional(),
    archived: z.boolean().optional(),
    markedUnread: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0)

export const recallWindowHoursDefault = 72
export const allowedReactionEmojis = [
  "👍",
  "❤️",
  "😂",
  "😮",
  "😢",
  "🙏",
  "🎉",
  "🔥",
  "👏",
  "🤝",
  "💯",
  "✨",
  "😍",
  "🤔",
  "😅",
  "👌",
] as const
export const reactionEmojiSchema = z.enum(allowedReactionEmojis)
export const reactionInputSchema = z.strictObject({
  emoji: reactionEmojiSchema,
  active: z.boolean(),
})
export const reactionResultSchema = z.object({
  messageId: id,
  reactions: z.array(reactionSummarySchema),
})
export type ReactionResult = z.infer<typeof reactionResultSchema>

export const forwardMessagesInputSchema = z.strictObject({
  targetConversationId: id,
  messageIds: z.array(id).min(1).max(20),
})
export const forwardMessagesResultSchema = z.object({
  items: z.array(messageSchema),
  failed: z.array(z.object({ messageId: id, code: z.string() })),
})

export const messageSearchQuerySchema = z.strictObject({
  q: z.string().trim().min(2).max(100),
  limit: pageSize,
  beforeSeq: seq.optional(),
})
export const messageSearchItemSchema = z.object({
  id,
  conversationId: id,
  seq,
  text: z.string(),
  createdAt: timestamp,
  senderActorId: id,
  senderName: z.string().nullable().optional(),
  conversationTitle: z.string().nullable().optional(),
})
export const messageSearchPageSchema = z.object({
  items: z.array(messageSearchItemSchema),
  hasMore: z.boolean(),
})
export type MessageSearchItem = z.infer<typeof messageSearchItemSchema>

export const updateGroupSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(80).optional(),
    announcement: z.string().trim().max(500).nullable().optional(),
    avatarAttachmentId: id.nullable().optional(),
    invitePolicy: groupPermissionPolicySchema.optional(),
    editInfoPolicy: groupPermissionPolicySchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0)

export const groupSharedKindSchema = z.enum(["image", "file", "link"])
export type GroupSharedKind = z.infer<typeof groupSharedKindSchema>

export const groupSharedCursorSchema = z
  .string()
  .min(3)
  .max(80)
  .refine((value) => {
    const [s, key, ...extra] = value.split("~")
    return (
      !extra.length && seq.safeParse(s).success && id.safeParse(key).success
    )
  })

export const groupSharedQuerySchema = z.strictObject({
  kind: groupSharedKindSchema.default("image"),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  cursor: groupSharedCursorSchema.optional(),
})
export type GroupSharedQuery = z.infer<typeof groupSharedQuerySchema>

const sharedItemBase = {
  messageId: id,
  seq,
  senderActorId: id,
  senderName: z.string().nullable().optional(),
  createdAt: timestamp,
}
export const groupSharedItemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("image"),
    attachmentId: id,
    fileName: z.string().min(1).max(200),
    mimeType: attachmentMimeSchema,
    sizeBytes: z.number().int().positive(),
    ...sharedItemBase,
  }),
  z.object({
    kind: z.literal("file"),
    attachmentId: id,
    fileName: z.string().min(1).max(200),
    mimeType: attachmentMimeSchema,
    sizeBytes: z.number().int().positive(),
    ...sharedItemBase,
  }),
  z.object({
    kind: z.literal("link"),
    url: z.string().url().max(2048),
    host: z.string().min(1).max(253),
    excerpt: z.string().max(160),
    ...sharedItemBase,
  }),
])
export type GroupSharedItem = z.infer<typeof groupSharedItemSchema>
export const groupSharedPageSchema = z.object({
  items: z.array(groupSharedItemSchema),
  nextCursor: groupSharedCursorSchema.nullable(),
})
export type GroupSharedPage = z.infer<typeof groupSharedPageSchema>

export const avatarUpdateInputSchema = z.strictObject({ attachmentId: id })
export const avatarUpdateResultSchema = z.object({
  image: z.string().min(1).max(300),
})

export const socketInputSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("ping") }),
  z.strictObject({
    type: z.literal("hello"),
    capabilities: z.array(z.enum(["group-im", "agent-dm"])).max(2),
  }),
  z.strictObject({
    type: z.literal("subscribe"),
    conversationId: id,
    requestId: id,
  }),
  z.strictObject({ type: z.literal("unsubscribe") }),
  z.strictObject({
    type: z.literal("typing"),
    conversationId: id,
    isTyping: z.boolean(),
  }),
])

const envelope = z.object({
  version: z.literal(1),
  eventId: id,
  occurredAt: timestamp,
  conversationId: id,
})

export const imEventSchema = z.discriminatedUnion("type", [
  envelope.extend({
    type: z.literal("agent.run.delta"),
    payload: agentRunSummarySchema.omit({ output: true }).extend({
      baseRevision: z.number().int().nonnegative(),
      delta: z.string(),
    }),
  }),
  envelope.extend({
    type: z.literal("agent.run.refresh"),
    payload: z.object({ id }),
  }),
  envelope.extend({
    type: z.literal("agent.run.updated"),
    payload: agentRunSummarySchema,
  }),
  envelope.extend({
    type: z.literal("message.created"),
    payload: messageSchema,
  }),
  envelope.extend({
    type: z.literal("message.updated"),
    payload: messageSchema,
  }),
  envelope.extend({
    type: z.literal("reaction.updated"),
    payload: reactionResultSchema,
  }),

  envelope.extend({
    type: z.literal("conversation.changed"),
    payload: z.strictObject({}),
  }),
  envelope.extend({
    type: z.literal("member.updated"),
    payload: z.object({ actorId: id }),
  }),
  envelope.extend({
    type: z.literal("member.revoked"),
    payload: z.strictObject({}),
  }),
  envelope.extend({
    type: z.literal("receipt.updated"),
    payload: z.strictObject({}),
  }),
])

export const socketOutputSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("pong") }),
  z.object({
    type: z.literal("subscribed"),
    conversationId: id,
    requestId: id,
    membershipVersion: z.number().int().positive().optional(),
  }),
  z.object({
    type: z.literal("error"),
    code: z.enum(["INVALID_FRAME", "CONVERSATION_NOT_FOUND"]),
    requestId: id.optional(),
  }),
  z.object({ type: z.literal("event"), event: imEventSchema }),
  z.object({
    type: z.literal("typing"),
    conversationId: id,
    actorId: id,
    name: z.string().min(1).max(80),
    isTyping: z.boolean(),
    occurredAt: timestamp,
  }),
])

export type Conversation = z.infer<typeof conversationSchema>
export type Message = z.infer<typeof messageSchema>
export type ImEvent = z.infer<typeof imEventSchema>
export type HistoryQuery = z.infer<typeof historyQuerySchema>
export type SocketInput = z.infer<typeof socketInputSchema>
export type SocketOutput = z.infer<typeof socketOutputSchema>

export type ConversationDetail = z.infer<typeof conversationDetailSchema>
