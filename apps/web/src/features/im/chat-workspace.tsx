"use client"

import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query"
import Link from "next/link"
import { type CSSProperties, useEffect, useState } from "react"
import { FlockLogo, IconArrowRight, IconUsers } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { useLocale, zhCN } from "@/lib/i18n/zh-cn"
import { ensurePrimaryAgent } from "@flockai/sdk"
import { useHydrateLocale } from "@/lib/i18n/use-hydrate-locale"
import { AgentsHubPage } from "./agents-hub"
import { useChatState } from "./chat-state"
import { Contacts } from "./contacts"
import { ConversationList } from "./conversation-list"
import { MessageTimeline } from "./message-timeline"
import { directoryKey } from "./agent-panel"
import { listKey } from "./history"
import { useRealtime } from "./use-realtime"

export function ChatWorkspace({
  actorId,
  name,
}: {
  actorId: string
  name: string
}) {
  const [cache] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1 } } }),
  )
  return (
    <QueryClientProvider client={cache}>
      <Workspace actorId={actorId} name={name} />
    </QueryClientProvider>
  )
}

function Workspace({ actorId, name }: { actorId: string; name: string }) {
  const selected = useChatState((store) => store.selected)
  const select = useChatState((store) => store.select)
  const view = useChatState((store) => store.view)
  const setView = useChatState((store) => store.setView)
  const [listWidth, setListWidth] = useState(320)
  const locale = useLocale()
  useHydrateLocale()
  const cache = useQueryClient()
  useEffect(() => {
    let cancelled = false
    ensurePrimaryAgent()
      .then(() => {
        if (cancelled) return
        void cache.invalidateQueries({ queryKey: listKey })
        void cache.invalidateQueries({ queryKey: directoryKey })
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [cache])
  const connectionLabel = {
    connecting: zhCN.connection.connecting,
    online: zhCN.connection.online,
    reconnecting: zhCN.connection.reconnecting,
    expired: zhCN.connection.expired,
  }
  const realtime = useRealtime(selected, actorId)

  useEffect(() => {
    const key = `flockai.conversation.${actorId}`
    let saved: string | null = null
    try {
      saved = sessionStorage.getItem(key)
    } catch {
      saved = null
    }
    // Keep a rail view chosen just before navigating here (e.g. /settings -> 智能体);
    // a plain mount defaults to "chat" and restores the last selected conversation.
    if (useChatState.getState().view === "chat") select(saved)
    else useChatState.setState({ selected: saved })
    return useChatState.subscribe((state, previous) => {
      if (state.selected === previous.selected) return
      try {
        if (state.selected) sessionStorage.setItem(key, state.selected)
        else sessionStorage.removeItem(key)
      } catch {
        // Storage unavailable; session selection stays in memory.
      }
    })
  }, [actorId, select])

  const statusBadge = (
    <div className="flex flex-wrap items-center gap-2 text-xs text-subtle">
      <span
        aria-hidden="true"
        className={
          realtime.status === "online"
            ? "size-2 shrink-0 rounded-full bg-emerald-500"
            : realtime.status === "reconnecting"
              ? "size-2 shrink-0 rounded-full bg-amber-500"
              : "size-2 shrink-0 rounded-full bg-quiet"
        }
      />
      <span className={realtime.error ? "text-destructive" : undefined}>
        {realtime.error || connectionLabel[realtime.status]}
      </span>
      {realtime.error && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="rounded-md"
          onClick={realtime.retry}
        >
          {zhCN.connection.retrySync}
        </Button>
      )}
      {realtime.status === "expired" && (
        <Link
          href="/login"
          className="font-medium text-brand-text hover:underline"
        >
          {zhCN.connection.relogin}
        </Link>
      )}
    </div>
  )

  if (view === "contacts") {
    return (
      <main
        data-locale={locale}
        className="h-full min-h-0 overflow-y-auto bg-panel p-4 sm:p-7"
      >
        <div className="mx-auto max-w-3xl">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-medium text-subtle">
              {zhCN.contacts.title}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="rounded-lg"
              onClick={() => setView("chat")}
            >
              {zhCN.conversation.backToList}
            </Button>
          </div>
          <Contacts actorId={actorId} close={() => setView("chat")} />
        </div>
      </main>
    )
  }

  if (view === "agents") {
    return (
      <main
        data-locale={locale}
        aria-label={zhCN.agents.pageTitle}
        className="h-full min-h-0 overflow-y-auto bg-panel"
      >
        <AgentsHubPage />
      </main>
    )
  }

  const listClass = selected
    ? "hidden h-full min-w-0 shrink-0 md:block"
    : "h-full w-full min-w-0 shrink-0 md:block"

  return (
    <main data-locale={locale} className="flex h-full min-h-0 min-w-0 bg-panel">
      <div className={listClass}>
        <div
          className="h-full w-full md:w-[var(--list-w)]"
          style={{ "--list-w": `${listWidth}px` } as CSSProperties}
        >
          <ConversationList
            name={name}
            actorId={actorId}
            statusSlot={!selected ? statusBadge : undefined}
          />
        </div>
      </div>
      {selected && (
        <hr
          tabIndex={0}
          aria-label={zhCN.connection.resizeList}
          aria-orientation="vertical"
          aria-valuenow={listWidth}
          aria-valuemin={260}
          aria-valuemax={440}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft")
              setListWidth((w) => Math.max(260, w - 16))
            else if (event.key === "ArrowRight")
              setListWidth((w) => Math.min(440, w + 16))
          }}
          onMouseDown={(event) => {
            event.preventDefault()
            const startX = event.clientX
            const startWidth = listWidth
            const onMove = (move: MouseEvent) => {
              const next = Math.min(
                440,
                Math.max(260, startWidth + move.clientX - startX),
              )
              setListWidth(next)
            }
            const onUp = () => {
              document.removeEventListener("mousemove", onMove)
              document.removeEventListener("mouseup", onUp)
            }
            document.addEventListener("mousemove", onMove)
            document.addEventListener("mouseup", onUp)
          }}
          className="hidden w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-primary/40 md:block"
        />
      )}
      {selected ? (
        <div className="flex h-full min-w-0 flex-1 flex-col">
          <MessageTimeline
            key={selected}
            id={selected}
            actorId={actorId}
            headerStatus={statusBadge}
            connectionState={realtime.status}
            sendTyping={realtime.sendTyping}
          />
        </div>
      ) : (
        <section
          aria-label={zhCN.connection.welcomeTitle}
          className="chat-weave hidden h-full min-w-0 flex-1 flex-col items-center justify-center p-8 text-center md:flex"
        >
          <FlockLogo className="mb-5 size-14" />
          <h2 className="text-xl font-bold text-ink">
            {zhCN.connection.welcomeTitle}
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-subtle">
            {zhCN.connection.welcomeBody}
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-6 rounded-lg"
            onClick={() => setView("contacts")}
          >
            <IconUsers className="size-4" />
            {zhCN.connection.viewContacts}
            <IconArrowRight className="size-3.5" />
          </Button>
        </section>
      )}
    </main>
  )
}
