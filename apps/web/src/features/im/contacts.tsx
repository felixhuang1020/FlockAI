"use client"

import {
  addFriend,
  findContacts,
  listFriends,
  respondToFriend,
  startDirect,
} from "@flockai/sdk"
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import { AccountField } from "@/features/auth/account-field"
import { useChatState } from "./chat-state"
import { listKey } from "./history"

const friendsKey = ["im", "friends"] as const

export function useFriends() {
  return useInfiniteQuery({
    queryKey: friendsKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => listFriends(pageParam, signal),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  })
}

export function Contacts({
  actorId,
  close,
}: {
  actorId: string
  close: () => void
}) {
  const cache = useQueryClient()
  const select = useChatState((store) => store.select)
  const [query, setQuery] = useState("")
  const search = useQuery({
    queryKey: ["im", "contacts", query],
    enabled: query.length >= 2,
    queryFn: ({ signal }) => findContacts(query, signal),
  })
  const friends = useFriends()
  const rows = friends.data?.pages.flatMap((page) => page.items) ?? []
  const action = useMutation({
    mutationFn: async ({
      id,
      kind,
    }: {
      id: string
      kind: "request" | "accepted" | "rejected" | "direct"
    }) => {
      if (kind === "request") return addFriend(id)
      if (kind === "direct") {
        const conversation = await startDirect(id)
        select(conversation.id)
        void cache.invalidateQueries({ queryKey: listKey })
        close()
        return
      }
      return respondToFriend(id, kind)
    },
    onSuccess: () => void cache.invalidateQueries({ queryKey: friendsKey }),
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = new FormData(event.currentTarget).get("query")
    if (typeof value === "string") setQuery(value.trim())
  }

  return (
    <section
      aria-label="联系人"
      className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5"
    >
      <h2 className="text-xl font-semibold">联系人</h2>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <AccountField
          id="contact-search"
          name="query"
          label="显示名或 Actor ID"
          minLength={2}
          maxLength={80}
          required
        />
        <Button type="submit">搜索</Button>
      </form>
      {search.isError && <p role="alert">搜索失败，请重试。</p>}
      {query && search.data?.items.length === 0 && <p>未找到联系人。</p>}
      <ul className="flex flex-col gap-2">
        {search.data?.items.map((item) => (
          <li
            key={item.actorId}
            className="flex items-center justify-between gap-3"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <span className="wrap-anywhere">{item.name}</span>
              <code className="wrap-anywhere text-xs text-muted-foreground">
                {item.actorId}
              </code>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={
                action.isPending ||
                rows.some(
                  (row) =>
                    row.peer.actorId === item.actorId &&
                    row.status !== "rejected",
                )
              }
              onClick={() =>
                action.mutate({ id: item.actorId, kind: "request" })
              }
            >
              发送好友申请
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
        <h3 className="font-medium">好友与申请</h3>
        <Button
          size="sm"
          variant="outline"
          onClick={() => void friends.refetch()}
        >
          刷新好友
        </Button>
      </div>
      {friends.isSuccess && !rows.length && (
        <p className="text-sm text-muted-foreground">暂无好友申请。</p>
      )}
      {friends.isError && <p role="alert">无法加载好友。</p>}
      <ul className="flex flex-col gap-3">
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <span>{row.peer.name}</span>
            {row.status === "accepted" ? (
              <Button
                size="sm"
                variant="outline"
                disabled={action.isPending}
                onClick={() =>
                  action.mutate({ id: row.peer.actorId, kind: "direct" })
                }
              >
                打开私聊
              </Button>
            ) : row.status === "pending" && row.requestedBy !== actorId ? (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate({ id: row.id, kind: "accepted" })
                  }
                >
                  接受
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate({ id: row.id, kind: "rejected" })
                  }
                >
                  拒绝
                </Button>
              </div>
            ) : (
              <span className="text-sm text-muted-foreground">
                {row.status === "pending" ? "等待接受" : "已拒绝"}
              </span>
            )}
          </li>
        ))}
      </ul>
      {friends.hasNextPage && (
        <Button variant="outline" onClick={() => void friends.fetchNextPage()}>
          更多好友
        </Button>
      )}
      {action.isError && (
        <p role="alert" className="text-sm text-destructive">
          操作失败，请刷新后重试。
        </p>
      )}
    </section>
  )
}
