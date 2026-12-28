"use client"

import { directInputSchema } from "@flockai/protocol"
import { ImRequestError, listConversations, startDirect } from "@flockai/sdk"
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import { AccountField } from "@/features/auth/account-field"
import { useChatState } from "./chat-state"
import { CreateGroup } from "./group-controls"
import { listKey } from "./history"

export function ConversationList({ name }: { name: string }) {
  const client = useQueryClient()
  const selected = useChatState((store) => store.selected)
  const select = useChatState((store) => store.select)
  const [error, setError] = useState("")
  const list = useInfiniteQuery({
    queryKey: listKey,
    queryFn: ({ pageParam, signal }) => listConversations(pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
  const create = useMutation({
    mutationFn: startDirect,
    onSuccess: (conversation) => {
      select(conversation.id)
      void client.invalidateQueries({ queryKey: listKey })
    },
    onError: (problem) => {
      setError(
        problem instanceof ImRequestError && problem.status === 404
          ? "找不到该 Actor ID。"
          : "无法发起私聊，请重试。",
      )
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const input = directInputSchema.safeParse({
      peerActorId: new FormData(form).get("peer"),
    })
    if (!input.success) {
      setError("请输入有效的 Actor ID。")
      return
    }
    setError("")
    create.mutate(input.data.peerActorId, { onSuccess: () => form.reset() })
  }

  const conversations = list.data?.pages.flatMap((page) => page.items) ?? []
  // A just-created conversation can sort beyond the loaded pages.
  if (
    create.data &&
    !conversations.some((item) => item.id === create.data?.id)
  ) {
    conversations.unshift(create.data)
  }
  return (
    <aside
      aria-label="会话列表"
      className="flex min-w-0 flex-col gap-5 rounded-2xl border border-border bg-card p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 className="truncate text-xl font-semibold">{name}</h2>
        <h3 className="text-sm font-medium text-muted-foreground">私聊</h3>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <AccountField
          id="peer-actor"
          label="对方的 Actor ID"
          name="peer"
          maxLength={36}
          required
          autoComplete="off"
        />
        <Button type="submit" disabled={!list.isFetched || create.isPending}>
          发起私聊
        </Button>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
      <CreateGroup />
      <div className="flex flex-col gap-2 border-t border-border pt-4">
        {list.isPending && (
          <p className="text-sm text-muted-foreground">正在加载会话…</p>
        )}
        {list.isError && (
          <Button variant="outline" onClick={() => void list.refetch()}>
            重新加载会话
          </Button>
        )}
        {list.isSuccess && !conversations.length && (
          <p className="text-sm text-muted-foreground">还没有私聊。</p>
        )}
        {conversations.map((item) => (
          <Button
            key={item.id}
            variant={selected === item.id ? "secondary" : "ghost"}
            className="justify-start"
            aria-pressed={selected === item.id}
            onClick={() => select(item.id)}
          >
            <span className="truncate">
              {item.type === "direct" ? item.peer.name : item.title}
            </span>
            {!!item.unreadCount && (
              <span className="sr-only">{item.unreadCount} 条未读</span>
            )}
            {!!item.unreadCount && (
              <span
                className="ml-auto rounded-full bg-primary px-2 text-xs text-primary-foreground"
                aria-hidden="true"
              >
                {item.unreadCount}
              </span>
            )}
          </Button>
        ))}
        {list.hasNextPage && (
          <Button
            variant="outline"
            onClick={() => void list.fetchNextPage()}
            disabled={list.isFetchingNextPage}
          >
            更多会话
          </Button>
        )}
      </div>
    </aside>
  )
}
