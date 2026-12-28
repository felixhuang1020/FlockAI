import { z } from "zod"

export const conversationsPath = "/api/v1/conversations"
export const imSocketPath = "/api/v1/ws"

const id = z.uuid().toLowerCase()
const seq = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,18})$/)
  .refine((value) => value.length < 19 || value <= "9223372036854775807")
const timestamp = z.iso.datetime()
const pageSize = z.coerce.number().int().positive().max(100).optional()

export const conversationIdSchema = id
export const directInputSchema = z.strictObject({ peerActorId: id })
export const conversationListQuerySchema = z.strictObject({
  afterId: id.optional(),
  limit: pageSize,
})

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
})

export const conversationSchema = z.object({
  id,
  type: z.literal("direct"),
  peer: z.object({ actorId: id, name: z.string().min(1).max(80) }),
})

export const messageSchema = z.object({
  id,
  conversationId: id,
  senderActorId: id,
  clientMessageId: id,
  seq,
  parts: z.tuple([z.object({ type: z.literal("text"), text: z.string() })]),
  status: z.literal("completed"),
  createdAt: timestamp,
})

export const conversationPageSchema = z.object({
  items: z.array(conversationSchema),
  nextCursor: id.nullable(),
})
export const historyPageSchema = z.object({
  items: z.array(messageSchema),
  hasMore: z.boolean(),
})

export const socketInputSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("ping") }),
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
    type: z.literal("message.created"),
    payload: messageSchema,
  }),
  envelope.extend({
    type: z.literal("conversation.changed"),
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
