import {
  type ConnectionStatus,
  connectIm,
  ImRequestError,
  imSocketUrl,
} from "@flockai/sdk"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { agentRunsKey, applyAgentEvent } from "./agent-runs"
import { useChatState } from "./chat-state"
import {
  catchUp,
  compareSeq,
  detailKey,
  type History,
  historyKey,
  listKey,
  mergeHistory,
} from "./history"

export function useRealtime(selected: string | null, actorId: string) {
  const cache = useQueryClient()
  const [status, setStatus] = useState<ConnectionStatus>("connecting")
  const [error, setError] = useState("")
  const [attempt, retry] = useState(0)

  useEffect(() => {
    const lifecycle = new AbortController()
    const { signal } = lifecycle
    let requestId = ""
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
        else setError("历史同步失败")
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
            setError("无法订阅此会话")
          }
          if (frame.type !== "event" || seen.has(frame.event.eventId)) return
          const { event } = frame
          seen.add(event.eventId)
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
            event.type === "receipt.updated"
          ) {
            void cache.invalidateQueries({
              queryKey: detailKey(event.conversationId),
            })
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
    } catch {
      setError("无法连接实时服务")
      return () => lifecycle.abort()
    }

    if (attempt > 0 && selected) void synchronize(selected)

    return () => {
      lifecycle.abort()
      connection.send({ type: "unsubscribe" })
      connection.close()
    }
  }, [cache, selected, attempt, actorId])

  return { status, error, retry: () => retry((value) => value + 1) }
}
