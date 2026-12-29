"use client"

import {
  decideBotChange,
  getBotChanges,
  getPersonaHistory,
  rollbackPersona,
} from "@flockai/sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { agentProfileCopy as copy, zhCN } from "@/lib/i18n/zh-cn"
import { directoryKey } from "./agent-panel"
import { formatActivityLabel } from "./message-utils"

const changesKey = (id: string) => ["bot-change-proposals", id]
const historyKey = (id: string) => ["persona-history", id]

export function BotChangeCards({
  agentId,
  runId,
  kind,
}: {
  agentId: string
  runId?: string
  kind?: "memory" | "persona"
}) {
  const cache = useQueryClient()
  const query = useQuery({
    queryKey: changesKey(agentId),
    queryFn: ({ signal }) => getBotChanges(agentId, signal),
    refetchInterval: runId ? false : 15_000,
  })
  const mutation = useMutation({
    mutationFn: ({
      id,
      action,
    }: {
      id: string
      action: "accept" | "dismiss"
    }) => decideBotChange(agentId, id, action),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: changesKey(agentId) }),
        cache.invalidateQueries({ queryKey: historyKey(agentId) }),
        cache.invalidateQueries({ queryKey: ["agent-memory", agentId] }),
        cache.invalidateQueries({ queryKey: directoryKey }),
      ])
    },
  })
  const items =
    query.data?.items.filter(
      (item) =>
        (!runId || item.runId === runId) && (!kind || item.kind === kind),
    ) ?? []
  if (
    !items.length &&
    !mutation.isError &&
    !query.isError &&
    !mutation.isSuccess
  )
    return null
  return (
    <div className="space-y-2">
      {items.map((item) => (
        <section
          key={item.id}
          className="space-y-2 rounded-lg border border-line-soft bg-inset p-3 text-sm"
        >
          <p className="font-medium">
            {item.kind === "memory"
              ? copy.changeMemoryTitle
              : copy.changePersonaTitle}
          </p>
          <p className="text-xs text-subtle">{copy.changeNotice}</p>
          {item.kind === "persona" && (
            <p className="text-xs text-subtle">{copy.changePersonaWarning}</p>
          )}
          <p className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words">
            {item.text}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate({ id: item.id, action: "accept" })}
            >
              {copy.changeAccept}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={mutation.isPending}
              onClick={() =>
                mutation.mutate({ id: item.id, action: "dismiss" })
              }
            >
              {copy.changeDismiss}
            </Button>
          </div>
        </section>
      ))}
      {mutation.isSuccess && (
        <p role="status" className="text-xs text-brand-text">
          {mutation.variables?.action === "accept"
            ? copy.changeAccepted
            : copy.changeDismissed}
        </p>
      )}
      {(mutation.isError || query.isError) && (
        <p role="alert" className="text-xs text-destructive">
          {copy.changeError}
        </p>
      )}
    </div>
  )
}

export function PersonaHistoryPanel({ agentId }: { agentId: string }) {
  const cache = useQueryClient()
  const query = useQuery({
    queryKey: historyKey(agentId),
    queryFn: ({ signal }) => getPersonaHistory(agentId, signal),
  })
  const [confirm, setConfirm] = useState<string>()
  const mutation = useMutation({
    mutationFn: (id: string) => rollbackPersona(agentId, id),
    onSuccess: async () => {
      setConfirm(undefined)
      await Promise.all([
        cache.invalidateQueries({ queryKey: historyKey(agentId) }),
        cache.invalidateQueries({ queryKey: directoryKey }),
      ])
    },
  })
  if (query.isPending)
    return <p className="text-sm text-subtle">{zhCN.agents.loading}</p>
  if (!query.data)
    return (
      <p role="alert" className="text-sm text-destructive">
        {copy.changeError}
      </p>
    )
  return (
    <section className="space-y-3 text-sm" aria-label={copy.personaHistory}>
      <p className="font-medium">{copy.personaCurrent}</p>
      <p className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-inset p-2">
        {query.data.instructions}
      </p>
      {query.data.items.length === 0 && (
        <p className="text-xs text-subtle">{copy.personaEmpty}</p>
      )}
      {query.data.items.map((version) => (
        <article
          key={version.id}
          className="space-y-2 rounded-lg border border-line-soft p-3"
        >
          <time
            className="text-xs text-subtle"
            dateTime={version.createdAt}
            title={new Date(version.createdAt).toLocaleString("zh-CN", {
              hour12: false,
            })}
          >
            {formatActivityLabel(version.createdAt)}
          </time>
          <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words">
            {version.instructions}
          </p>
          {confirm === version.id ? (
            <div className="space-y-2">
              <p className="text-xs text-subtle">
                {copy.personaRestoreConfirm}
              </p>
              <Button
                type="button"
                size="sm"
                disabled={mutation.isPending}
                onClick={() => mutation.mutate(version.id)}
              >
                {copy.personaRestore}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirm(undefined)}
              >
                {copy.cancelEdit}
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirm(version.id)}
              disabled={mutation.isPending}
            >
              {copy.personaRestore}
            </Button>
          )}
        </article>
      ))}
      {mutation.isError && (
        <p role="alert" className="text-xs text-destructive">
          {copy.changeError}
        </p>
      )}
    </section>
  )
}
