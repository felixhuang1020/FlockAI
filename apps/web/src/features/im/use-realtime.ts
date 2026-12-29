import type { ConversationDetail } from "@flockai/protocol"
import {
  type ConnectionStatus,
  connectIm,
  ImRequestError,
  imSocketUrl,
} from "@flockai/sdk"
import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useRef, useState } from "react"
import { zhCN } from "@/lib/i18n/zh-cn"
import { agentRunsKey, applyAgentEvent } from "./agent-runs"
import { useChatState } from "./chat-state"
import {
  currentNotificationPermission,
  evaluateIncomingAlert,
  messagePreviewText,
  playMessageChime,
  showDesktopNotification,
} from "./message-alerts"
import {
  applyReactionEvent,
  catchUp,
  compareSeq,
  detailKey,
  type History,
  historyKey,
  listKey,
  mergeHistory,
} from "./history"

function cachedMutedFor(data: unknown, conversationId: string): boolean {
  if (!data || typeof data !== "object") return false
  const pages = (data as { pages?: unknown }).pages
  if (Array.isArray(pages))
    return pages.some((page) => cachedMutedFor(page, conversationId))
  const items = (data as { items?: unknown }).items
  if (!Array.isArray(items)) return false
  for (const item of items) {
    if (
      item &&
      typeof item === "object" &&
      (item as { id?: unknown }).id === conversationId
    )
      return Boolean((item as { muted?: unknown }).muted)
  }
  return false
}

export function useRealtime(selected: string | null, actorId: string) {
  const cache = useQueryClient()
  const [status, setStatus] = useState<ConnectionStatus>("connecting")
  const [error, setError] = useState("")
  const [attempt, retry] = useState(0)
  const connectionRef = useRef<ReturnType<typeof connectIm> | null>(null)
  const sendTyping = useCallback(
    (conversationId: string, isTyping: boolean) => {
      if (isTyping && !useChatState.getState().typingEnabled) return
      connectionRef.current?.send({ type: "typing", conversationId, isTyping })
    },
    [],
  )

  useEffect(() => {
    const lifecycle = new AbortController()
    const { signal } = lifecycle
    let requestId = ""
    const typingTimers = new Map<
      string,
      { timer: ReturnType<typeof setTimeout>; occurredAt: string }
    >()
    function clearAllTypingTimers() {
      for (const entry of typingTimers.values()) clearTimeout(entry.timer)
      typingTimers.clear()
      useChatState.getState().clearAllTyping()
    }
    function dropTypingMember(
      conversationId: string,
      memberActorId: string,
      messageCreatedAt?: string,
    ) {
      const key = `${conversationId}:${memberActorId}`
      const entry = typingTimers.get(key)
      if (messageCreatedAt && entry) {
        if (Date.parse(entry.occurredAt) > Date.parse(messageCreatedAt)) return
      }
      if (entry) clearTimeout(entry.timer)
      typingTimers.delete(key)
      useChatState.getState().clearTypingMember(conversationId, memberActorId)
    }
    let syncing = false
    let queued = false
    const seen = new Set<string>()

    async function synchronize(id: string) {
      if (syncing) {
        queued = true
        return
      }
      syncing = true
      setError("")
      try {
        do {
          queued = false
          await catchUp(cache, id, signal)
        } while (queued && !signal.aborted)
      } catch (problem) {
        if (signal.aborted) return
        if (problem instanceof ImRequestError && problem.status === 401)
          setStatus("expired")
        else setError(zhCN.connection.syncFailed)
      } finally {
        syncing = false
      }
    }

    const origin =
      process.env.NEXT_PUBLIC_WS_ORIGIN ??
      (window.location.protocol === "http:"
        ? (process.env.NEXT_PUBLIC_API_ORIGIN ?? "http://127.0.0.1:3001")
        : undefined)

    let connection: ReturnType<typeof connectIm>
    try {
      connection = connectIm(
        imSocketUrl(window.location.origin, origin),
        (frame) => {
          if (frame.type === "ready") {
            setError("")
            void cache.invalidateQueries({ queryKey: listKey })
            if (selected)
              void cache.invalidateQueries({ queryKey: detailKey(selected) })
            if (selected) {
              requestId = crypto.randomUUID()
              connection.send({
                type: "subscribe",
                conversationId: selected,
                requestId,
              })
            }
          }
          if (
            frame.type === "subscribed" &&
            frame.requestId === requestId &&
            frame.conversationId === selected
          ) {
            const key = historyKey(frame.conversationId)
            const cached = cache.getQueryData<History>(key)
            if (
              cached &&
              frame.membershipVersion !== undefined &&
              cached.membershipVersion !== frame.membershipVersion
            ) {
              cache.removeQueries({ queryKey: key })
            }
            void cache.invalidateQueries({
              queryKey: agentRunsKey(frame.conversationId),
            })
            void synchronize(frame.conversationId)
          }
          if (frame.type === "typing") {
            const key = `${frame.conversationId}:${frame.actorId}`
            const previous = typingTimers.get(key)
            if (previous) clearTimeout(previous.timer)
            typingTimers.delete(key)
            if (
              !useChatState.getState().typingEnabled ||
              frame.actorId === actorId
            ) {
              useChatState
                .getState()
                .clearTypingMember(frame.conversationId, frame.actorId)
              return
            }
            if (!frame.isTyping) {
              useChatState
                .getState()
                .clearTypingMember(frame.conversationId, frame.actorId)
              return
            }
            useChatState
              .getState()
              .recordTyping(frame.conversationId, frame.actorId, frame.name)
            const timer = setTimeout(() => {
              typingTimers.delete(key)
              useChatState
                .getState()
                .clearTypingMember(frame.conversationId, frame.actorId)
            }, 5_000)
            typingTimers.set(key, { timer, occurredAt: frame.occurredAt })
            return
          }
          if (
            frame.type === "error" &&
            frame.requestId === requestId &&
            selected
          ) {
            useChatState.getState().revoke(selected)
            cache.removeQueries({ queryKey: historyKey(selected) })
            cache.removeQueries({ queryKey: detailKey(selected) })
            cache.removeQueries({ queryKey: agentRunsKey(selected) })
            void cache.invalidateQueries({ queryKey: listKey })
            setError(zhCN.connection.subscribeFailed)
          }
          if (frame.type !== "event" || seen.has(frame.event.eventId)) return
          const { event } = frame
          seen.add(event.eventId)
          if (event.type === "message.created") {
            dropTypingMember(
              event.conversationId,
              event.payload.senderActorId,
              event.payload.createdAt,
            )
            const message = event.payload
            const state = useChatState.getState()
            let muted = false
            for (const [, data] of cache.getQueriesData({
              queryKey: listKey,
            })) {
              if (cachedMutedFor(data, event.conversationId)) {
                muted = true
                break
              }
            }
            const decision = evaluateIncomingAlert({
              desktopEnabled: state.desktopNotificationsEnabled,
              soundEnabled: state.soundEnabled,
              permission: currentNotificationPermission(),
              senderActorId: message.senderActorId,
              viewerActorId: actorId,
              conversationId: event.conversationId,
              selectedConversationId: state.selected,
              documentHidden:
                typeof document !== "undefined" &&
                document.visibilityState === "hidden",
              muted,
            })
            if (decision.sound) playMessageChime()
            if (decision.notify) {
              const senderName = cache
                .getQueryData<ConversationDetail>(
                  detailKey(event.conversationId),
                )
                ?.members.find((m) => m.actorId === message.senderActorId)?.name
              const preview = message.parts[0]?.text?.trim()
                ? messagePreviewText(message)
                : message.attachments?.[0]?.kind === "image"
                  ? zhCN.message.imageTag
                  : zhCN.message.fileTag
              showDesktopNotification(
                senderName || zhCN.brand.name,
                preview,
                event.conversationId,
              )
            }
          }
          const oldest = seen.values().next().value
          if (seen.size > 512 && oldest) seen.delete(oldest)
          if (
            event.type === "agent.run.updated" ||
            event.type === "agent.run.delta" ||
            event.type === "agent.run.refresh"
          ) {
            if (event.conversationId === selected) applyAgentEvent(cache, event)
            return
          }
          void cache.invalidateQueries({ queryKey: listKey })
          if (event.type === "member.revoked") {
            clearAllTypingTimers()
            useChatState.getState().revoke(event.conversationId)
            cache.removeQueries({ queryKey: historyKey(event.conversationId) })
            cache.removeQueries({ queryKey: detailKey(event.conversationId) })
            cache.removeQueries({
              queryKey: agentRunsKey(event.conversationId),
            })
            return
          }
          if (
            event.type === "member.updated" ||
            event.type === "receipt.updated" ||
            event.type === "conversation.changed"
          ) {
            void cache.invalidateQueries({
              queryKey: detailKey(event.conversationId),
            })
          }
          if (
            event.type === "member.updated" &&
            event.conversationId === selected
          ) {
            void cache.invalidateQueries({
              queryKey: historyKey(event.conversationId),
            })
          }
          if (
            event.type === "conversation.changed" &&
            event.conversationId === selected
          ) {
            void cache.invalidateQueries({
              queryKey: historyKey(event.conversationId),
            })
          }
          if (
            event.type === "message.updated" &&
            event.conversationId === selected
          ) {
            const key = historyKey(event.conversationId)
            const current = cache.getQueryData<History>(key)
            if (current)
              cache.setQueryData(key, mergeHistory(current, [event.payload]))
            return
          }
          if (
            event.type === "reaction.updated" &&
            event.conversationId === selected
          ) {
            const key = historyKey(event.conversationId)
            const current = cache.getQueryData<History>(key)
            if (current)
              cache.setQueryData(
                key,
                applyReactionEvent(current, event.payload),
              )
            return
          }
          if (
            event.type === "member.updated" &&
            event.payload.actorId === actorId &&
            event.conversationId === selected
          ) {
            // A delayed removal notification may be followed by a newer membership.
            cache.removeQueries({ queryKey: historyKey(selected) })
            void synchronize(selected)
          }
          if (
            event.type === "message.created" &&
            event.conversationId === selected
          ) {
            const key = historyKey(event.conversationId)
            const current = cache.getQueryData<History>(key)
            if (current) {
              if (compareSeq(event.payload.seq, current.coveredThrough) <= 0)
                return
              const next = mergeHistory(current, [event.payload])
              cache.setQueryData(key, next)
              if (compareSeq(event.payload.seq, next.coveredThrough) <= 0)
                return
            }
            void synchronize(event.conversationId)
          }
        },
        setStatus,
      )
      connectionRef.current = connection
    } catch {
      setError(zhCN.connection.connectFailed)
      return () => lifecycle.abort()
    }

    if (attempt > 0 && selected) void synchronize(selected)

    return () => {
      lifecycle.abort()
      clearAllTypingTimers()
      connectionRef.current = null
      connection.send({ type: "unsubscribe" })
      connection.close()
    }
  }, [cache, selected, attempt, actorId])

  return {
    status,
    error,
    retry: () => retry((value) => value + 1),
    sendTyping,
  }
}
