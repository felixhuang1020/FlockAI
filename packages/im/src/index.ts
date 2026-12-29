import {
  type AttachmentRow,
  attachmentRowsForMessages,
  changeGroupMember,
  chatRunTriggerVisible,
  createGroup,
  type Database,
  findVisibleSourceMessages,
  insertDirect,
  insertMessage,
  isConversationMember,
  lastVisibleMessageRows,
  listActiveMembers,
  listConversationRows,
  listFriendRows,
  listGroupShared,
  listGroupNotices,
  listMessageRows,
  lockConversation,
  type MessageRow,
  markEventDelivered,
  mentionIdsByMessage,
  reactionSummariesByMessage,
  readConversationRow,
  readConversationRowsByIds,
  readMessage,
  readOutboxBatch,
  recallMessage,
  requestFriend,
  respondToFriend,
  searchContacts,
  searchMessages,
  setMessageReaction,
  updateConversationPreferences,
  updateGroupDetails,
  updateReadCursor,
  visibleReply,
} from "@flockai/database"
import type {
  Conversation,
  GroupNotice,
  GroupSharedQuery,
  HistoryQuery,
  ImEvent,
  LastMessagePreview,
  Message,
  ReactionSummary,
} from "@flockai/protocol"
import type { ToolRegistry } from "@flockai/tools"
import {
  attachmentInfoFromRow,
  attachmentKind,
  type createAttachmentService,
} from "./attachments"

export * from "./attachments"
export * from "./preview"

import {
  markdownToPlainText,
  normalizePreviewNames,
  normalizeQuickPrompts,
} from "./preview"

export * from "./s3-storage"

type ConversationRow = Awaited<ReturnType<typeof listConversationRows>>[number]
type AttachmentService = ReturnType<typeof createAttachmentService>

function conversationDto(
  row: ConversationRow,
  lastMessage?: LastMessagePreview | null,
): Conversation {
  const common = {
    id: row.id,
    lastActivityAt: row.lastActivityAt.toISOString(),
    unreadCount: row.unreadCount,
    pinned: Boolean(row.pinnedAt),
    muted: Boolean(row.isMuted),
    archived: Boolean(row.archivedAt),
    markedUnread: Boolean(row.markedUnread),
    unreadMention: Boolean(row.unreadMention),
    ...(lastMessage !== undefined ? { lastMessage } : {}),
  }
  if (row.type === "group" && row.title)
    return {
      ...common,
      type: "group",
      title: row.title,
      announcement: row.announcement ?? null,
      avatarAttachmentId: row.avatarAttachmentId ?? null,
      invitePolicy: row.invitePolicy ?? "admins",
      editInfoPolicy: row.editInfoPolicy ?? "admins",
      ...(normalizePreviewNames(row.memberPreviewNames).length
        ? { previewNames: normalizePreviewNames(row.memberPreviewNames) }
        : {}),
      ...(row.agentCount > 0 ? { agentCount: row.agentCount } : {}),
    }
  if (row.type === "direct" && row.peerActorId && row.peerName) {
    return {
      ...common,
      type: "direct",
      peer: {
        actorId: row.peerActorId,
        name: row.peerName,
        ...(row.peerImage ? { image: row.peerImage } : {}),
        ...(row.agentId && row.agentAvatar && row.agentEnabled !== null
          ? {
              agent: {
                id: row.agentId,
                avatar: row.agentAvatar,
                ...(row.agentColor ? { color: row.agentColor } : {}),
                enabled: row.agentEnabled,
                isPrimary: row.peerIsPrimary ?? false,
                ...(normalizeQuickPrompts(row.agentQuickPrompts).length
                  ? {
                      quickPrompts: normalizeQuickPrompts(
                        row.agentQuickPrompts,
                      ),
                    }
                  : {}),
              },
            }
          : {}),
      },
    }
  }
  throw new Error("Incomplete conversation")
}

function previewOfRow(
  row: {
    seq: bigint
    text: string
    format?: string
    status: string
    createdAt: Date
    senderActorId: string
    senderName: string | null
  },
  attachments: AttachmentRow[],
): LastMessagePreview {
  let kind: "text" | "image" | "file" = "text"
  const baseText =
    row.format === "markdown" ? markdownToPlainText(row.text) : row.text
  let preview = baseText.slice(0, 90)
  if (row.status === "recalled") {
    preview = "消息已撤回"
  } else if (attachments.length > 0) {
    const first = attachments[0]
    kind =
      first && attachmentKind(first.mimeType) === "image" ? "image" : "file"
    if (!preview) {
      preview =
        kind === "image"
          ? attachments.length > 1
            ? `[图片] 等 ${attachments.length} 个文件`
            : "[图片]"
          : `[文件] ${first?.fileName ?? "附件"}`
    }
  }
  return {
    seq: row.seq.toString(),
    kind,
    preview,
    senderActorId: row.senderActorId,
    senderName: row.senderName,
    createdAt: row.createdAt.toISOString(),
  }
}

function messageDto(
  row: MessageRow,
  quote?: { id: string; text: string; seq?: bigint } | null,
  mentionIds?: string[],
  attachments: AttachmentRow[] = [],
  reactions: ReactionSummary[] = [],
): Message {
  if (row.status === "recalled") {
    return {
      id: row.id,
      conversationId: row.conversationId,
      senderActorId: row.senderActorId,
      clientMessageId: row.clientMessageId,
      seq: row.seq.toString(),
      parts: [{ type: "text", text: "" }],
      status: "recalled",
      ...(row.forwarded ? { forwarded: true } : {}),
      createdAt: row.createdAt.toISOString(),
    }
  }
  const reply = !row.replyToMessageId
    ? undefined
    : quote
      ? {
          visible: true as const,
          id: quote.id,
          excerpt: quote.text
            ? (/[*`[\]]|^\s*#|^\s*>/m.test(quote.text)
                ? markdownToPlainText(quote.text)
                : quote.text
              ).slice(0, 160)
            : "[附件消息]",
        }
      : { visible: false as const }
  const extraParts = attachments.map((item) =>
    attachmentKind(item.mimeType) === "image"
      ? ({ type: "image", attachmentId: item.id } as const)
      : ({ type: "file", attachmentId: item.id } as const),
  )
  return {
    id: row.id,
    conversationId: row.conversationId,
    senderActorId: row.senderActorId,
    clientMessageId: row.clientMessageId,
    seq: row.seq.toString(),
    parts: [{ type: "text", text: row.text }, ...extraParts],
    ...(attachments.length
      ? { attachments: attachments.map(attachmentInfoFromRow) }
      : {}),
    status: "completed",
    ...(row.forwarded ? { forwarded: true } : {}),
    ...(reactions.length ? { reactions } : {}),
    createdAt: row.createdAt.toISOString(),
    format: row.format === "markdown" ? row.format : undefined,
    reply,
    ...(mentionIds?.length ? { mentionActorIds: mentionIds } : {}),
  }
}

function noticeDto(row: {
  id: string
  boundarySeq: bigint
  text: string
  createdAt: Date
}): GroupNotice {
  return {
    id: row.id,
    boundarySeq: row.boundarySeq.toString(),
    text: row.text,
    createdAt: row.createdAt.toISOString(),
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
          ({
            agentId,
            agentAvatar,
            agentColor,
            agentEnabled,
            agentIsPrimary,
            ...member
          }) => ({
            ...member,
            lastReadSeq: member.lastReadSeq.toString(),
            visibleAfterSeq: member.visibleAfterSeq.toString(),
            ...(agentId && agentAvatar && agentEnabled !== null
              ? {
                  agent: {
                    id: agentId,
                    avatar: agentAvatar,
                    ...(agentColor ? { color: agentColor } : {}),
                    enabled: agentEnabled,
                    isPrimary: agentIsPrimary ?? false,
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

  async function sendMessage(
    id: string,
    actorId: string,
    input: {
      clientMessageId: string
      text: string
      format?: "plain" | "markdown"
      replyToMessageId?: string
      mentionActorIds?: string[]
      confirmedTools?: string[]
      attachmentIds?: string[]
      forwarded?: boolean
      runMode?: "quick" | "smart"
    },
  ) {
    const attachmentIds = input.attachmentIds ?? []
    if (!input.text && !attachmentIds.length)
      return { status: "invalid-attachment" } as const
    const result = await insertMessage(db, id, actorId, input, {
      toolRegistry: options.toolRegistry,
    })
    if (result.status !== "ok") return result
    const mentions = await mentionIdsByMessage(db, [result.row.id])
    const attachmentMap = await attachmentRowsForMessages(db, [result.row.id])
    const reactions = await reactionSummariesByMessage(
      db,
      [result.row.id],
      actorId,
    )
    return {
      status: "ok" as const,
      message: messageDto(
        result.row,
        result.reply,
        mentions.get(result.row.id),
        attachmentMap.get(result.row.id),
        reactions.get(result.row.id),
      ),
    }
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
          announcement: null,
          avatarAttachmentId: null,
          invitePolicy: "admins" as const,
          editInfoPolicy: "admins" as const,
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

    async updatePreferences(
      id: string,
      actorId: string,
      input: {
        pinned?: boolean
        muted?: boolean
        archived?: boolean
        markedUnread?: boolean
      },
    ) {
      const updated = await updateConversationPreferences(
        db,
        id,
        actorId,
        input,
      )
      if (!updated) return null
      const row = await readConversationRow(db, id, actorId)
      return row ? conversationDto(row) : null
    },

    async updateGroup(
      id: string,
      actorId: string,
      input: {
        title?: string
        announcement?: string | null
        avatarAttachmentId?: string | null
        invitePolicy?: "admins" | "all"
        editInfoPolicy?: "admins" | "all"
      },
    ) {
      const result = await updateGroupDetails(db, id, actorId, input)
      if (result.status !== "ok") return result
      return detail(id, actorId).then((row) =>
        row
          ? { status: "ok" as const, detail: row }
          : { status: "missing" as const },
      )
    },

    detail,

    shared: (id: string, actorId: string, query: GroupSharedQuery) =>
      listGroupShared(db, id, actorId, query),

    async list(
      actorId: string,
      limit: number,
      afterId?: string,
      cursor?: string,
      includeGroups = false,
      extra: { archivedOnly?: boolean; offset?: number } = {},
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
        extra,
      )
      const page = rows.slice(0, limit)
      const last = page.at(-1)
      const lastMessageRows = await lastVisibleMessageRows(
        db,
        actorId,
        page.map((row) => row.id),
      )
      const lastAttachmentMap = await attachmentRowsForMessages(
        db,
        lastMessageRows.map((row) => row.id),
      )
      const previewMap = new Map<string, LastMessagePreview>()
      for (const row of lastMessageRows) {
        previewMap.set(
          row.conversationId,
          previewOfRow(row, lastAttachmentMap.get(row.id) ?? []),
        )
      }
      return {
        items: page.map((row) =>
          conversationDto(row, previewMap.get(row.id) ?? null),
        ),
        nextCursor:
          extra.offset !== undefined
            ? null
            : rows.length > limit && last
              ? includeGroups
                ? `${last.lastActivityAt.toISOString()}~${last.id}`
                : last.id
              : null,
        ...(extra.offset !== undefined
          ? {
              nextOffset: rows.length > limit ? extra.offset + limit : null,
            }
          : {}),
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
        if (query.afterSeq === undefined && query.aroundSeq === undefined)
          page.reverse()
        const messageIds = page.map(({ message }) => message.id)
        const mentions = await mentionIdsByMessage(tx, messageIds)
        const attachmentMap = await attachmentRowsForMessages(tx, messageIds)
        const reactions = await reactionSummariesByMessage(
          tx,
          messageIds,
          actorId,
        )
        let notices: GroupNotice[] = []
        if (access.conversation.type === "group" && page.length > 0) {
          const base = BigInt(page[0]?.message.seq ?? "0")
          const offsets = page.map(({ message }) =>
            Number(BigInt(message.seq) - base),
          )
          const minSeq = base + BigInt(Math.min(...offsets))
          const maxSeq = base + BigInt(Math.max(...offsets))
          const rows = await listGroupNotices(
            tx,
            id,
            membership.visibleAfterSeq,
            { minSeq, maxSeq },
          )
          notices = rows.map(noticeDto)
        }
        return {
          items: page.map(({ message, reply }) =>
            messageDto(
              message,
              reply,
              mentions.get(message.id),
              attachmentMap.get(message.id),
              reactions.get(message.id),
            ),
          ),
          ...(notices.length ? { notices } : {}),
          hasMore: rows.length > limit,
          ...(access.conversation.type === "group" && {
            visibleAfterSeq: membership.visibleAfterSeq.toString(),
            membershipVersion: membership.membershipVersion,
          }),
        }
      })
    },

    send: sendMessage,

    async recall(
      id: string,
      messageId: string,
      actorId: string,
      windowHours: number,
    ) {
      const result = await recallMessage(
        db,
        id,
        messageId,
        actorId,
        windowHours,
      )
      if (result.status !== "ok") return result
      return {
        status: "ok" as const,
        message: messageDto(result.row),
      }
    },

    async react(
      id: string,
      messageId: string,
      actorId: string,
      emoji: string,
      active: boolean,
    ) {
      const result = await setMessageReaction(
        db,
        id,
        messageId,
        actorId,
        emoji,
        active,
      )
      if (result.status !== "ok") return result
      const summaries = await reactionSummariesByMessage(
        db,
        [messageId],
        actorId,
      )
      return {
        status: "ok" as const,
        result: {
          messageId,
          reactions: summaries.get(messageId) ?? [],
        },
      }
    },

    async forward(
      targetId: string,
      actorId: string,
      sourceIds: string[],
      attachmentService?: AttachmentService,
    ) {
      const uniqueIds = [...new Set(sourceIds)]
      if (!(await isConversationMember(db, targetId, actorId)))
        return { status: "missing" as const }
      const sources = await findVisibleSourceMessages(db, actorId, uniqueIds)
      const byId = new Map(sources.map(({ message }) => [message.id, message]))
      const allSourceAttachments = await attachmentRowsForMessages(
        db,
        sources.map(({ message }) => message.id),
      )
      const items: Message[] = []
      const failed: { messageId: string; code: string }[] = []
      for (const messageId of uniqueIds) {
        const source = byId.get(messageId)
        if (!source) {
          failed.push({ messageId, code: "MESSAGE_NOT_VISIBLE" })
          continue
        }
        const sourceAttachments = allSourceAttachments.get(messageId) ?? []
        let clonedIds: string[] = []
        let clonedRows: AttachmentRow[] = []
        if (sourceAttachments.length) {
          if (!attachmentService) {
            failed.push({
              messageId,
              code: "ATTACHMENT_STORAGE_UNAVAILABLE",
            })
            continue
          }
          const clone = await attachmentService.cloneForForward(
            actorId,
            sourceAttachments,
          )
          if (clone.status !== "ok") {
            failed.push({
              messageId,
              code: "ATTACHMENT_STORAGE_UNAVAILABLE",
            })
            continue
          }
          clonedRows = clone.items
          clonedIds = clone.items.map((item) => item.id)
        }
        const sent = await sendMessage(targetId, actorId, {
          clientMessageId: crypto.randomUUID(),
          text: source.text,
          format: source.format === "markdown" ? "markdown" : "plain",
          forwarded: true,
          ...(clonedIds.length ? { attachmentIds: clonedIds } : {}),
        })
        if (sent.status === "ok") {
          items.push(sent.message)
        } else {
          if (attachmentService && clonedRows.length)
            await attachmentService.discardClones(clonedRows)
          failed.push({
            messageId,
            code:
              sent.status === "conflict"
                ? "MESSAGE_ID_CONFLICT"
                : sent.status === "missing"
                  ? "CONVERSATION_NOT_FOUND"
                  : "INVALID_INPUT",
          })
        }
      }
      return { status: "ok" as const, result: { items, failed } }
    },

    async search(
      actorId: string,
      query: string,
      limit: number,
      options: { conversationId?: string; beforeSeq?: string } = {},
    ) {
      const result = await searchMessages(db, actorId, query, limit, options)
      const conversationIds = [
        ...new Set(result.items.map((i) => i.conversationId)),
      ]
      const titles = new Map<string, string>()
      if (conversationIds.length && !options.conversationId) {
        const rows = await readConversationRowsByIds(
          db,
          actorId,
          conversationIds,
        )
        for (const row of rows) {
          const label = row.title ?? row.peerName
          if (label) titles.set(row.id, label)
        }
      }
      return {
        items: result.items.map((item) => ({
          id: item.id,
          conversationId: item.conversationId,
          seq: item.seq.toString(),
          text: item.text.slice(0, 200),
          createdAt: item.createdAt.toISOString(),
          senderActorId: item.senderActorId,
          senderName: item.senderName,
          ...(titles.get(item.conversationId)
            ? { conversationTitle: titles.get(item.conversationId) }
            : {}),
        })),
        hasMore: result.hasMore,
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
        if (event.type === "reaction.updated") {
          const row = await readMessage(tx, id, event.payload.messageId)
          if (!row || row.seq <= boundary || row.status !== "completed") return
          const summaries = await reactionSummariesByMessage(
            tx,
            [row.id],
            actorId,
          )
          emit({
            ...event,
            payload: {
              messageId: row.id,
              reactions: summaries.get(row.id) ?? [],
            },
          })
          return
        }
        if (
          event.type !== "message.created" &&
          event.type !== "message.updated"
        ) {
          emit(event)
          return
        }
        const row = await readMessage(tx, id, event.payload.id)
        if (!row || row.seq <= boundary) return
        const quote =
          row.status === "completed" && row.replyToMessageId
            ? await visibleReply(tx, id, row.replyToMessageId, boundary)
            : null
        const mentions =
          row.status === "completed"
            ? await mentionIdsByMessage(tx, [row.id])
            : new Map<string, string[]>()
        const attachmentMap =
          row.status === "completed"
            ? await attachmentRowsForMessages(tx, [row.id])
            : new Map<string, AttachmentRow[]>()
        const reactions =
          row.status === "completed"
            ? await reactionSummariesByMessage(tx, [row.id], actorId)
            : new Map<string, ReactionSummary[]>()
        emit({
          ...event,
          type: row.status === "recalled" ? "message.updated" : event.type,
          payload: messageDto(
            row,
            quote,
            mentions.get(row.id),
            attachmentMap.get(row.id),
            reactions.get(row.id),
          ),
        })
      })
    },

    async flushOutbox(
      publish: (event: ImEvent, memberIds: string[]) => Promise<void>,
    ) {
      const rows = await readOutboxBatch(db, 100)
      const messageIds = rows.flatMap(({ message }) =>
        message ? [message.id] : [],
      )
      const mentions = await mentionIdsByMessage(db, messageIds)
      const attachmentMap = await attachmentRowsForMessages(db, messageIds)
      for (const { event, message, memberIds } of rows) {
        const envelope = {
          version: 1 as const,
          eventId: event.id,
          conversationId: event.conversationId,
          occurredAt: event.occurredAt.toISOString(),
        }
        let frame: ImEvent
        if (
          event.type === "message.created" ||
          event.type === "message.updated"
        ) {
          if (!message) throw new Error("Outbox message is missing")
          const type =
            event.type === "message.updated" || message.status === "recalled"
              ? "message.updated"
              : "message.created"
          frame = {
            ...envelope,
            type,
            payload: messageDto(
              message,
              undefined,
              mentions.get(message.id),
              message.status === "completed"
                ? attachmentMap.get(message.id)
                : [],
            ),
          }
        } else if (event.type === "reaction.updated") {
          if (!message) throw new Error("Outbox message is missing")
          frame = {
            ...envelope,
            type: "reaction.updated",
            payload: { messageId: message.id, reactions: [] },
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
