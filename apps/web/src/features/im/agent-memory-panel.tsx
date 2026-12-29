"use client"

import { agentMemoryLimit } from "@flockai/protocol"
import {
  deleteAgentMemoryNote,
  getAgentMemory,
  saveAgentMemoryNote,
  setAgentMemoryEnabled,
} from "@flockai/sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { agentProfileCopy as copy, zhCN } from "@/lib/i18n/zh-cn"

export function AgentMemoryPanel({ agentId }: { agentId: string }) {
  const cache = useQueryClient()
  const queryKey = ["agent-memory", agentId]
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => getAgentMemory(agentId, signal),
  })
  const [draft, setDraft] = useState("")
  const [editing, setEditing] = useState<string>()
  const [deleting, setDeleting] = useState<string>()
  // The toggle is a controlled checkbox, so the pending value has to be applied
  // in the same render as the click. Deriving it from the query cache alone
  // lets the box render back to its stale state before the response arrives.
  const [pendingEnabled, setPendingEnabled] = useState<boolean>()
  const mutation = useMutation({
    mutationFn: async (
      action:
        | { kind: "toggle"; enabled: boolean }
        | { kind: "save"; text: string; id?: string }
        | { kind: "delete"; id: string },
    ) => {
      if (action.kind === "toggle")
        await setAgentMemoryEnabled(agentId, action.enabled)
      else if (action.kind === "save")
        await saveAgentMemoryNote(agentId, action.text, action.id)
      else await deleteAgentMemoryNote(agentId, action.id)
      return action.kind
    },
    onMutate: async (action) => {
      if (action.kind !== "toggle") return undefined
      await cache.cancelQueries({ queryKey })
      const previous =
        cache.getQueryData<Awaited<ReturnType<typeof getAgentMemory>>>(queryKey)
      if (previous)
        cache.setQueryData(queryKey, { ...previous, enabled: action.enabled })
      return previous
    },
    onError: (_error, _action, previous) => {
      setPendingEnabled(undefined)
      if (previous) cache.setQueryData(queryKey, previous)
    },
    onSuccess: async (kind) => {
      if (kind === "save") {
        setDraft("")
        setEditing(undefined)
      }
      if (kind === "delete") {
        setDeleting(undefined)
        setEditing(undefined)
        setDraft("")
      }
      await cache.invalidateQueries({ queryKey })
      setPendingEnabled(undefined)
    },
  })
  if (query.isPending)
    return <p className="text-sm text-subtle">{zhCN.agents.loading}</p>
  if (!query.data)
    return (
      <p role="alert" className="text-sm text-destructive">
        {copy.memoryError}
      </p>
    )
  const { enabled: storedEnabled, items } = query.data
  const enabled = pendingEnabled ?? storedEnabled
  return (
    <section className="space-y-3 text-sm" aria-label={copy.memory}>
      <p className="text-xs leading-relaxed text-subtle">{copy.memoryNotice}</p>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={enabled}
          disabled={mutation.isPending}
          onChange={(event) => {
            const next = event.target.checked
            setPendingEnabled(next)
            mutation.mutate({ kind: "toggle", enabled: next })
          }}
        />
        {copy.memoryEnabled}
      </label>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (draft.trim() && (editing || items.length < agentMemoryLimit))
            mutation.mutate({ kind: "save", text: draft, id: editing })
        }}
      >
        <label htmlFor="memory-note" className="block font-medium">
          {copy.memoryText}
        </label>
        <textarea
          id="memory-note"
          className="w-full rounded-md border border-line-soft bg-transparent p-2 text-sm"
          rows={3}
          maxLength={500}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={mutation.isPending}
        />
        <p className="text-xs text-subtle">{copy.memoryLimit}</p>
        <div className="flex gap-2">
          <Button
            size="sm"
            type="submit"
            disabled={
              !draft.trim() ||
              mutation.isPending ||
              (!editing && items.length >= agentMemoryLimit)
            }
          >
            {editing ? copy.memorySave : copy.memoryAdd}
          </Button>
          {editing && (
            <Button
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => {
                setEditing(undefined)
                setDraft("")
              }}
            >
              {copy.cancelEdit}
            </Button>
          )}
        </div>
      </form>
      {mutation.isError && (
        <p role="alert" className="text-xs text-destructive">
          {copy.memoryError}
        </p>
      )}
      {items.length === 0 && (
        <p className="text-xs text-subtle">{copy.memoryEmpty}</p>
      )}
      {items.map((note) => (
        <article
          key={note.id}
          className="space-y-2 rounded-lg border border-line-soft p-3"
        >
          <p className="whitespace-pre-wrap break-words">{note.text}</p>
          {deleting === note.id ? (
            <div className="space-y-2">
              <p className="text-xs text-subtle">{copy.memoryDeleteConfirm}</p>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={mutation.isPending}
                onClick={() => mutation.mutate({ kind: "delete", id: note.id })}
              >
                {copy.memoryDelete}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDeleting(undefined)}
              >
                {copy.cancelEdit}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={mutation.isPending}
                onClick={() => {
                  setEditing(note.id)
                  setDraft(note.text)
                }}
              >
                {copy.memoryEdit}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={mutation.isPending}
                onClick={() => setDeleting(note.id)}
              >
                {copy.memoryDelete}
              </Button>
            </div>
          )}
        </article>
      ))}
    </section>
  )
}
