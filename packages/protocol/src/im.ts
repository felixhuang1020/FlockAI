import { z } from "zod"
import { agentPeerSchema, agentRunSummarySchema, toolNameSchema } from "./agent"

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
  })
  .refine((value) => !(value.cursor && value.afterId))

export const historyQuerySchema = z
  .strictObject({
    beforeSeq: seq.optional(),
    afterSeq: seq.optional(),
    limit: pageSize,
  })
  .refine(
    (value) => value.beforeSeq === undefined || value.afterSeq === undefined,
  )

export const sendMessageSchema = z.strictObject({
  clientMessageId: id,
  text: z.string().trim().min(1).max(4_000),
  format: z.enum(["plain", "markdown"]).optional(),
  replyToMessageId: id.optional(),
  mentionActorIds: z.array(id).max(16).optional(),
  confirmedTools: z.array(toolNameSchema).max(16).optional(),
})

const conversationBase = z.object({
  id,
  unreadCount: z.number().int().nonnegative().optional(),
  lastActivityAt: timestamp.optional(),
})

export const conversationSchema = z.discriminatedUnion("type", [
  conversationBase.extend({
    type: z.literal("direct"),
    peer: contactSchema.extend({ agent: agentPeerSchema.optional() }),
  }),
  conversationBase.extend({
    type: z.literal("group"),
    title: z.string().min(1).max(80),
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

export const messageSchema = z.object({
  id,
  conversationId: id,
  senderActorId: id,
  clientMessageId: id,
  seq,
  parts: z.tuple([z.object({ type: z.literal("text"), text: z.string() })]),
  status: z.literal("completed"),
  createdAt: timestamp,
  format: z.enum(["plain", "markdown"]).optional(),
  reply: replySchema.optional(),
  mentionActorIds: z.array(id).max(16).optional(),
})

export const conversationPageSchema = z.object({
  items: z.array(conversationSchema),
  nextCursor: z.string().nullable(),
})
export const historyPageSchema = z.object({
  items: z.array(messageSchema),
  hasMore: z.boolean(),
  visibleAfterSeq: seq.optional(),
  membershipVersion: z.number().int().positive().optional(),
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
])

export type Conversation = z.infer<typeof conversationSchema>
export type Message = z.infer<typeof messageSchema>
export type ImEvent = z.infer<typeof imEventSchema>
export type HistoryQuery = z.infer<typeof historyQuerySchema>
export type SocketInput = z.infer<typeof socketInputSchema>
export type SocketOutput = z.infer<typeof socketOutputSchema>

export type ConversationDetail = z.infer<typeof conversationDetailSchema>
