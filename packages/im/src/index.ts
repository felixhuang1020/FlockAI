import {
  changeGroupMember,
  chatRunTriggerVisible,
  createGroup,
  type Database,
  insertDirect,
  insertMessage,
  isConversationMember,
  listActiveMembers,
  listConversationRows,
  listFriendRows,
  listMessageRows,
  lockConversation,
  type MessageRow,
  markEventDelivered,
  mentionIdsByMessage,
  readConversationRow,
  readMessage,
  readOutboxBatch,
  requestFriend,
  respondToFriend,
  searchContacts,
  updateReadCursor,
  visibleReply,
} from "@flockai/database"
import type {
  Conversation,
  HistoryQuery,
  ImEvent,
  Message,
} from "@flockai/protocol"
import type { ToolRegistry } from "@flockai/tools"

function conversationDto(
  row: Awaited<ReturnType<typeof listConversationRows>>[number],
): Conversation {
  const common = {
    id: row.id,
    lastActivityAt: row.lastActivityAt.toISOString(),
    unreadCount: row.unreadCount,
  }
  if (row.type === "group" && row.title)
    return {
      ...common,
      type: "group",
      title: row.title,
      ...(row.agentCount > 0 ? { agentCount: row.agentCount } : {}),
    }
  if (row.type === "direct" && row.peerActorId && row.peerName) {
    return {
      ...common,
      type: "direct",
      peer: {
        actorId: row.peerActorId,
        name: row.peerName,
        ...(row.agentId && row.agentAvatar && row.agentEnabled !== null
          ? {
              agent: {
                id: row.agentId,
                avatar: row.agentAvatar,
                enabled: row.agentEnabled,
              },
            }
          : {}),
      },
    }
  }
  throw new Error("Incomplete conversation")
}

function messageDto(
  row: MessageRow,
  quote?: { id: string; text: string } | null,
  mentionIds?: string[],
): Message {
  const reply = !row.replyToMessageId
    ? undefined
    : quote
      ? {
          visible: true as const,
          id: quote.id,
          excerpt: quote.text.slice(0, 160),
        }
      : { visible: false as const }
  return {
    id: row.id,
    conversationId: row.conversationId,
    senderActorId: row.senderActorId,
    clientMessageId: row.clientMessageId,
    seq: row.seq.toString(),
    parts: [{ type: "text", text: row.text }],
    status: "completed",
    createdAt: row.createdAt.toISOString(),
    format: row.format === "markdown" ? row.format : undefined,
    reply,
    ...(mentionIds?.length ? { mentionActorIds: mentionIds } : {}),
  }
}

export function createIm(
  db: Database,
  options: { toolRegistry?: ToolRegistry } = {},
) {
  async function detail(id: string, actorId: string) {
    return db.transaction(async (tx) => {
      const access = await lockConversation(tx, id, actorId, "share")
      if (!access) return null
      const row = await readConversationRow(tx, id, actorId)
      if (!row) return null
      const members = await listActiveMembers(tx, id)
      return {
        conversation: conversationDto(row),
        members: members.map(
          ({ agentId, agentAvatar, agentEnabled, ...member }) => ({
            ...member,
            lastReadSeq: member.lastReadSeq.toString(),
            visibleAfterSeq: member.visibleAfterSeq.toString(),
            ...(agentId && agentAvatar && agentEnabled !== null
              ? {
                  agent: {
                    id: agentId,
                    avatar: agentAvatar,
                    enabled: agentEnabled,
                  },
                }
              : {}),
          }),
        ),
        membershipVersion: access.membership.membershipVersion,
        visibleAfterSeq: access.membership.visibleAfterSeq.toString(),
      }
    })
  }

  return {
    isMember: (id: string, actorId: string) =>
      isConversationMember(db, id, actorId),
    contacts: (actorId: string, query: string, limit: number) =>
      searchContacts(db, actorId, query, limit),
    requestFriend: (actorId: string, other: string) =>
      requestFriend(db, actorId, other),
    respondToFriend: (
      id: string,
      actorId: string,
      status: "accepted" | "rejected",
    ) => respondToFriend(db, id, actorId, status),
    async friends(actorId: string, limit: number, afterId?: string) {
      const rows = await listFriendRows(db, actorId, limit + 1, afterId)
      const items = rows.slice(0, limit)
      return {
        items,
        nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
      }
    },

    async startDirect(actorId: string, peerId: string) {
      const row = await insertDirect(db, actorId, peerId)
      return row ? conversationDto(row) : null
    },

    async startGroup(
      actorId: string,
      title: string,
      ids: string[],
      agentIds: string[] = [],
      noticeAccepted = false,
    ) {
      const row = await createGroup(
        db,
        actorId,
        title,
        ids,
        agentIds,
        noticeAccepted,
      )
      return (
        row && {
          id: row.id,
          type: "group" as const,
          title,
          unreadCount: 0,
          lastActivityAt: row.lastActivityAt.toISOString(),
          ...(new Set(agentIds).size > 0
            ? { agentCount: new Set(agentIds).size }
            : {}),
        }
      )
    },
    changeMember: (
      id: string,
      actorId: string,
      target: string,
      action: "invite" | "remove" | "admin" | "member",
      options?: { noticeAccepted?: boolean },
    ) => changeGroupMember(db, id, actorId, target, action, options),
    markRead: (id: string, actorId: string, seq: string) =>
      updateReadCursor(db, id, actorId, BigInt(seq)),
    detail,

    async list(
      actorId: string,
      limit: number,
      afterId?: string,
      cursor?: string,
      includeGroups = false,
    ) {
      const [time, id] = cursor?.split("~") ?? []
      const anchor =
        time && id
          ? { id, activity: new Date(time) }
          : afterId
            ? { id: afterId }
            : undefined
      const rows = await listConversationRows(
        db,
        actorId,
        limit + 1,
        anchor,
        includeGroups,
      )
      const page = rows.slice(0, limit)
      const last = page.at(-1)
      return {
        items: page.map(conversationDto),
        nextCursor:
          rows.length > limit && last
            ? includeGroups
              ? `${last.lastActivityAt.toISOString()}~${last.id}`
              : last.id
            : null,
      }
    },

    async history(
      id: string,
      actorId: string,
      query: HistoryQuery,
      limit: number,
    ) {
      return db.transaction(async (tx) => {
        const access = await lockConversation(tx, id, actorId, "share")
        if (!access) return null
        const { membership } = access
        const rows = await listMessageRows(
          tx,
          id,
          limit + 1,
          membership.visibleAfterSeq,
          query,
        )
        const page = rows.slice(0, limit)
        if (query.afterSeq === undefined) page.reverse()
        const mentions = await mentionIdsByMessage(
          tx,
          page.map(({ message }) => message.id),
        )
        return {
          items: page.map(({ message, reply }) =>
            messageDto(message, reply, mentions.get(message.id)),
          ),
          hasMore: rows.length > limit,
          ...(access.conversation.type === "group" && {
            visibleAfterSeq: membership.visibleAfterSeq.toString(),
            membershipVersion: membership.membershipVersion,
          }),
        }
      })
    },

    async send(
      id: string,
      actorId: string,
      input: {
        clientMessageId: string
        text: string
        format?: "plain" | "markdown"
        replyToMessageId?: string
        mentionActorIds?: string[]
        confirmedTools?: string[]
      },
    ) {
      const result = await insertMessage(
        db,
        id,
        actorId,
        input,
        options.toolRegistry,
      )
      if (result.status !== "ok") return result
      const mentions = await mentionIdsByMessage(db, [result.row.id])
      return {
        status: "ok" as const,
        message: messageDto(
          result.row,
          result.reply,
          mentions.get(result.row.id),
        ),
      }
    },

    async subscribe(
      id: string,
      actorId: string,
      acknowledge: (membershipVersion: number) => void,
    ) {
      return db.transaction(async (tx) => {
        const access = await lockConversation(tx, id, actorId, "share")
        if (!access) return false
        acknowledge(access.membership.membershipVersion)
        return true
      })
    },

    async deliver(
      event: ImEvent,
      actorId: string,
      emit: (event: ImEvent) => void,
    ) {
      await db.transaction(async (tx) => {
        const id = event.conversationId
        const access = await lockConversation(tx, id, actorId, "share")
        if (!access) {
          if (
            event.type === "member.updated" &&
            event.payload.actorId === actorId
          ) {
            emit({ ...event, type: "member.revoked", payload: {} })
          }
          return
        }
        const boundary = access.membership.visibleAfterSeq
        if (event.type === "agent.run.updated") {
          if (await chatRunTriggerVisible(tx, event.payload.id, id, boundary))
            emit(event)
          return
        }
        if (event.type !== "message.created") {
          emit(event)
          return
        }
        if (BigInt(event.payload.seq) <= boundary) return
        if (!event.payload.reply) {
          emit(event)
          return
        }
        const row = await readMessage(tx, id, event.payload.id)
        if (!row) return
        const quote = row.replyToMessageId
          ? await visibleReply(tx, id, row.replyToMessageId, boundary)
          : null
        emit({
          ...event,
          payload: messageDto(row, quote, event.payload.mentionActorIds),
        })
      })
    },

    async flushOutbox(
      publish: (event: ImEvent, memberIds: string[]) => Promise<void>,
    ) {
      const rows = await readOutboxBatch(db, 100)
      const mentions = await mentionIdsByMessage(
        db,
        rows.flatMap(({ message }) => (message ? [message.id] : [])),
      )
      for (const { event, message, memberIds } of rows) {
        const envelope = {
          version: 1 as const,
          eventId: event.id,
          conversationId: event.conversationId,
          occurredAt: event.occurredAt.toISOString(),
        }
        let frame: ImEvent
        if (event.type === "message.created") {
          if (!message) throw new Error("Outbox message is missing")
          frame = {
            ...envelope,
            type: "message.created",
            payload: messageDto(message, undefined, mentions.get(message.id)),
          }
        } else if (event.type === "member.updated") {
          if (!event.targetActorId) throw new Error("Outbox member is missing")
          frame = {
            ...envelope,
            type: "member.updated",
            payload: { actorId: event.targetActorId },
          }
          if (!memberIds.includes(event.targetActorId))
            memberIds.push(event.targetActorId)
        } else {
          frame = {
            ...envelope,
            type:
              event.type === "receipt.updated"
                ? "receipt.updated"
                : "conversation.changed",
            payload: {},
          }
        }
        await publish(frame, memberIds)
        await markEventDelivered(db, event.id)
      }
    },
  }
}

export type Im = ReturnType<typeof createIm>
