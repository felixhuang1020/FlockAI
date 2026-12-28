"use client"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import Link from "next/link"
import { useState } from "react"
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
  const realtime = useRealtime(selected, actorId)
  const [showContacts, setShowContacts] = useState(false)
  return (
    <main className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">工作区</h1>
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="text-sm text-muted-foreground">
            {realtime.error || connectionLabel[realtime.status]}
          </p>
          <Button
            variant="outline"
            size="sm"
            aria-pressed={showContacts}
            onClick={() => setShowContacts((open) => !open)}
          >
            {showContacts ? "返回聊天" : "联系人"}
          </Button>
          {realtime.error && (
            <Button variant="outline" size="sm" onClick={realtime.retry}>
              重试同步
            </Button>
          )}
          {realtime.status === "expired" && (
            <Link
              href="/login"
              className="text-sm font-medium text-primary underline"
            >
              重新登录
            </Link>
          )}
        </div>
      </div>
      {showContacts ? (
        <Contacts actorId={actorId} close={() => setShowContacts(false)} />
      ) : (
        <div className="grid min-w-0 items-start gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
          <div className={selected ? "hidden min-w-0 md:block" : "min-w-0"}>
            <ConversationList name={name} />
          </div>
          {selected ? (
            <div className="flex min-w-0 flex-col gap-3">
              <Button
                type="button"
                variant="outline"
                className="self-start md:hidden"
                onClick={() => select(null)}
              >
                返回会话
              </Button>
              <MessageTimeline key={selected} id={selected} actorId={actorId} />
            </div>
          ) : (
            <section className="hidden rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground md:block">
              选择或发起一个私聊。
            </section>
          )}
        </div>
      )}
    </main>
  )
}
