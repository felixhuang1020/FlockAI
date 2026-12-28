import {
  type Database,
  insertDirect,
  insertMessage,
  isConversationMember,
  listDirectRows,
  listMessageRows,
  type MessageRow,
  markEventDelivered,
  readOutboxBatch,
} from "@flockai/database"
import type {
  Conversation,
  HistoryQuery,
  ImEvent,
  Message,
} from "@flockai/protocol"

function conversationDto(
  row: Awaited<ReturnType<typeof listDirectRows>>[number],
): Conversation {
  return {
    id: row.id,
    type: row.type,
    peer: { actorId: row.peerActorId, name: row.peerName },
  }
}

function messageDto(row: MessageRow): Message {
  return {
    id: row.id,
    conversationId: row.conversationId,
    senderActorId: row.senderActorId,
    clientMessageId: row.clientMessageId,
    seq: row.seq.toString(),
    parts: [{ type: "text", text: row.text }],
    status: "completed",
    createdAt: row.createdAt.toISOString(),
  }
}

export function createIm(db: Database) {
  return {
    isMember: (conversationId: string, actorId: string) =>
      isConversationMember(db, conversationId, actorId),

    async startDirect(actorId: string, peerId: string) {
      const row = await insertDirect(db, actorId, peerId)
      return row ? conversationDto(row) : null
    },

    async list(actorId: string, limit: number, afterId?: string) {
      const rows = await listDirectRows(db, actorId, limit + 1, afterId)
      const page = rows.slice(0, limit)
      return {
        items: page.map(conversationDto),
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      }
    },

    async history(
      conversationId: string,
      actorId: string,
      query: HistoryQuery,
      limit: number,
    ) {
      if (!(await isConversationMember(db, conversationId, actorId)))
        return null
      const rows = await listMessageRows(db, conversationId, limit + 1, query)
      const page = rows.slice(0, limit)
      if (query.afterSeq === undefined) page.reverse()
      return { items: page.map(messageDto), hasMore: rows.length > limit }
    },

    async send(
      conversationId: string,
      actorId: string,
      input: { clientMessageId: string; text: string },
    ) {
      const result = await insertMessage(db, conversationId, actorId, input)
      return result.status === "ok"
        ? ({ status: "ok", message: messageDto(result.row) } as const)
        : result
    },

    async flushOutbox(
      publish: (event: ImEvent, memberIds: string[]) => Promise<void>,
    ) {
      const rows = await readOutboxBatch(db, 100)
      for (const { event, message, memberIds } of rows) {
        const envelope = {
          version: 1 as const,
          eventId: event.id,
          conversationId: event.conversationId,
          occurredAt: event.occurredAt.toISOString(),
        }
        if (event.type === "message.created" && !message)
          throw new Error("Outbox message is missing")
        await publish(
          message
            ? {
                ...envelope,
                type: "message.created",
                payload: messageDto(message),
              }
            : { ...envelope, type: "conversation.changed", payload: {} },
          memberIds,
        )
        await markEventDelivered(db, event.id)
      }
    },
  }
}

export type Im = ReturnType<typeof createIm>
