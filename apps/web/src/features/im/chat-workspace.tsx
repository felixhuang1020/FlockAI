"use client"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import Link from "next/link"
import { useEffect, useState } from "react"
import { FlockLogo, IconArrowRight, IconChat } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { useChatState } from "./chat-state"
import { Contacts } from "./contacts"
import { ConversationList } from "./conversation-list"
import { MessageTimeline } from "./message-timeline"
import { useRealtime } from "./use-realtime"

const connectionLabel = {
  connecting: "正在连接",
  online: "实时连接正常",
  reconnecting: "连接中断，正在重连",
  expired: "登录已失效",
}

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
  const realtime = useRealtime(selected, actorId)

  useEffect(() => {
    const key = `flockai.conversation.${actorId}`
    try {
      select(sessionStorage.getItem(key))
    } catch {
      select(null)
    }
    return useChatState.subscribe((state, previous) => {
      if (state.selected === previous.selected) return
      try {
        if (state.selected) sessionStorage.setItem(key, state.selected)
        else sessionStorage.removeItem(key)
      } catch {
        // The workspace remains usable when browser storage is unavailable.
      }
    })
  }, [actorId, select])

  const statusBadge = (
    <div className="flex flex-wrap items-center gap-2 text-xs text-subtle">
      <span
        aria-hidden="true"
        className={
          realtime.status === "online"
            ? "size-2 shrink-0 rounded-full bg-[#1f9a5f] shadow-[0_0_0_3px_rgba(31,154,95,0.15)]"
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
          onClick={realtime.retry}
        >
          重试同步
        </Button>
      )}
      {realtime.status === "expired" && (
        <Link
          href="/login"
          className="font-medium text-brand-text underline-offset-4 hover:underline"
        >
          重新登录
        </Link>
      )}
    </div>
  )

  if (view === "contacts") {
    return (
      <main className="glass-pane flex h-full min-h-0 flex-col overflow-hidden rounded-[24px]">
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-3xl">
            <Contacts actorId={actorId} close={() => setView("chat")} />
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="flex h-full min-h-0 min-w-0 gap-2 sm:gap-3">
      <div
        className={
          selected
            ? "hidden h-full min-w-0 md:flex md:w-[320px] md:shrink-0 lg:w-[352px]"
            : "flex h-full min-w-0 flex-1 flex-col md:w-[320px] md:flex-none lg:w-[352px]"
        }
      >
        <ConversationList
          name={name}
          statusSlot={!selected ? statusBadge : undefined}
        />
      </div>
      {selected ? (
        <div className="flex h-full min-w-0 flex-1 flex-col">
          <MessageTimeline
            key={selected}
            id={selected}
            actorId={actorId}
            headerStatus={statusBadge}
          />
        </div>
      ) : (
        <section
          aria-label="会话欢迎页"
          className="glass-pane hidden min-w-0 flex-1 flex-col items-center justify-center rounded-[24px] bg-[var(--wallpaper)] p-8 text-center md:flex"
        >
          <div className="relative mb-6 grid place-items-center">
            <div
              aria-hidden="true"
              className="absolute size-32 rounded-full bg-mint-soft/70 blur-2xl"
            />
            <FlockLogo className="relative size-20 drop-shadow-[0_12px_24px_rgba(8,124,69,0.2)]" />
          </div>
          <h2 className="text-2xl font-bold text-ink">
            打开一个会话，开始协作
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-subtle">
            在左侧选择私聊、群聊或 AI
            会话，也可以通过右上角的新建按钮发起新对话。
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setView("contacts")}
            >
              <IconChat className="size-4" />
              查看联系人
            </Button>
          </div>
          <p className="mt-10 flex items-center gap-1.5 text-xs text-quiet">
            人与 AI 的原生协作空间
            <IconArrowRight className="size-3.5" />
            FlockAI
          </p>
        </section>
      )}
    </main>
  )
}
