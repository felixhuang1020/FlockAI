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
import { IconSearch, IconUserPlus, IconUsers } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { AccountField } from "@/features/auth/account-field"
import { useChatState } from "./chat-state"
import { avatarStyleFor } from "./conversation-list"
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
      className="flex flex-col gap-6 rounded-[20px] border border-line-soft bg-surface p-5 sm:p-7"
    >
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-2xl bg-mint-soft text-brand-text">
          <IconUsers className="size-5" />
        </span>
        <div>
          <h2 className="text-xl font-bold text-ink">联系人</h2>
          <p className="text-xs text-subtle">
            搜索用户、处理好友申请，或直接发起私聊
          </p>
        </div>
      </div>

      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <div className="min-w-[14rem] flex-1">
          <AccountField
            id="contact-search"
            name="query"
            label="显示名或 Actor ID"
            minLength={2}
            maxLength={80}
            placeholder="至少输入 2 个字符"
            required
          />
        </div>
        <Button type="submit" className="h-11 px-5">
          <IconSearch className="size-4" />
          搜索
        </Button>
      </form>
      {search.isError && (
        <p role="alert" className="text-sm text-destructive">
          搜索失败，请重试。
        </p>
      )}
      {query && search.data?.items.length === 0 && (
        <p className="rounded-xl bg-inset px-4 py-3 text-sm text-subtle">
          未找到联系人。
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {search.data?.items.map((item) => (
          <li
            key={item.actorId}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line-soft bg-inset/60 px-4 py-3"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className={`grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold ${avatarStyleFor(item.name)}`}
              >
                {Array.from(item.name)[0] ?? "·"}
              </span>
              <div className="flex min-w-0 flex-col">
                <span className="truncate font-semibold text-ink">
                  {item.name}
                </span>
                <code className="wrap-anywhere font-mono text-xs text-subtle">
                  {item.actorId}
                </code>
              </div>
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
              <IconUserPlus className="size-3.5" />
              发送好友申请
            </Button>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between gap-3 border-t border-line-soft pt-5">
        <h3 className="text-sm font-semibold text-ink">好友与申请</h3>
        <Button
          size="sm"
          variant="outline"
          onClick={() => void friends.refetch()}
        >
          刷新好友
        </Button>
      </div>
      {friends.isSuccess && !rows.length && (
        <p className="rounded-2xl bg-inset px-4 py-6 text-center text-sm text-subtle">
          暂无好友申请。在上方搜索其他用户即可发送好友邀请。
        </p>
      )}
      {friends.isError && (
        <p role="alert" className="text-sm text-destructive">
          无法加载好友。
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line-soft bg-surface px-4 py-3"
          >
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className={`grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold ${avatarStyleFor(row.peer.name)}`}
              >
                {Array.from(row.peer.name)[0] ?? "·"}
              </span>
              <span className="font-medium text-ink">{row.peer.name}</span>
            </div>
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
              <span className="rounded-full bg-mint px-3 py-1 text-xs text-brand-text">
                {row.status === "pending" ? "等待接受" : "已拒绝"}
              </span>
            )}
          </li>
        ))}
      </ul>
      {friends.hasNextPage && (
        <Button
          variant="outline"
          className="self-center"
          onClick={() => void friends.fetchNextPage()}
        >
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
