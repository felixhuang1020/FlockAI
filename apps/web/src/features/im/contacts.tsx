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
import { Avatar } from "@/components/avatar"
import { IconSearch, IconUserPlus } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { AccountField } from "@/features/auth/account-field"
import { zhCN } from "@/lib/i18n/zh-cn"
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
    <section aria-label={zhCN.contacts.title} className="flex flex-col gap-5">
      <div>
        <h2 className="text-lg font-bold text-ink">{zhCN.contacts.title}</h2>
        <p className="mt-0.5 text-xs text-subtle">{zhCN.contacts.sub}</p>
      </div>

      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <div className="min-w-[14rem] flex-1">
          <AccountField
            id="contact-search"
            name="query"
            label={zhCN.contacts.searchLabel}
            minLength={2}
            maxLength={80}
            placeholder={zhCN.contacts.placeholder}
            required
          />
        </div>
        <Button type="submit" className="h-11 rounded-lg px-4">
          <IconSearch className="size-4" />
          {zhCN.contacts.searchButton}
        </Button>
      </form>
      {search.isError && (
        <p role="alert" className="text-sm text-destructive">
          {zhCN.conversation.loadError}
        </p>
      )}
      {query && search.data?.items.length === 0 && (
        <p className="rounded-lg bg-inset px-4 py-3 text-sm text-subtle">
          {zhCN.contacts.emptySearch}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {search.data?.items.map((item) => (
          <li
            key={item.actorId}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-soft px-3.5 py-3"
          >
            <div className="flex min-w-0 items-center gap-3">
              <Avatar name={item.name} size="sm" badge={false} />
              <span className="truncate font-medium text-ink">{item.name}</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="rounded-lg"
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
              {zhCN.contacts.sendRequest}
            </Button>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between gap-3 border-t border-line-soft pt-4">
        <h3 className="text-sm font-semibold text-ink">
          {zhCN.contacts.friendRequests}
        </h3>
        <Button
          size="sm"
          variant="outline"
          className="rounded-lg"
          onClick={() => void friends.refetch()}
        >
          {zhCN.contacts.refreshFriends}
        </Button>
      </div>
      {friends.isSuccess && !rows.length && (
        <p className="rounded-lg bg-inset px-4 py-5 text-center text-xs text-subtle">
          {zhCN.contacts.emptyRequests}
        </p>
      )}
      {friends.isError && (
        <p role="alert" className="text-sm text-destructive">
          {zhCN.contacts.loadFailed}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-soft px-3.5 py-3"
          >
            <div className="flex items-center gap-3">
              <Avatar name={row.peer.name} size="sm" badge={false} />
              <span className="font-medium text-ink">{row.peer.name}</span>
            </div>
            {row.status === "accepted" ? (
              <Button
                size="sm"
                variant="outline"
                className="rounded-lg"
                disabled={action.isPending}
                onClick={() =>
                  action.mutate({
                    id: row.peer.actorId,
                    kind: "direct",
                  })
                }
              >
                {zhCN.contacts.openDirect}
              </Button>
            ) : row.status === "pending" && row.requestedBy !== actorId ? (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  className="rounded-lg"
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate({ id: row.id, kind: "accepted" })
                  }
                >
                  {zhCN.contacts.accept}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-lg"
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate({ id: row.id, kind: "rejected" })
                  }
                >
                  {zhCN.contacts.reject}
                </Button>
              </div>
            ) : (
              <span className="rounded-full bg-mint px-3 py-1 text-xs text-brand-text">
                {row.status === "pending"
                  ? zhCN.contacts.waiting
                  : zhCN.contacts.rejected}
              </span>
            )}
          </li>
        ))}
      </ul>
      {friends.hasNextPage && (
        <Button
          variant="outline"
          className="self-center rounded-lg"
          onClick={() => void friends.fetchNextPage()}
        >
          {zhCN.contacts.loadMore}
        </Button>
      )}
      {action.isError && (
        <p role="alert" className="text-sm text-destructive">
          {zhCN.conversation.memberOpFailed}
        </p>
      )}
    </section>
  )
}
