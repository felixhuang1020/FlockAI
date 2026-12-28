"use client"

import type { ConversationDetail } from "@flockai/protocol"
import { changeMember, startGroup } from "@flockai/sdk"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import { AccountField } from "@/features/auth/account-field"
import { useChatState } from "./chat-state"
import { useFriends } from "./contacts"
import { detailKey, listKey } from "./history"

const labels = { owner: "群主", admin: "管理员", member: "成员" }

export function CreateGroup() {
  const friends = useFriends()
  const cache = useQueryClient()
  const select = useChatState((store) => store.select)
  const [ids, setIds] = useState<string[]>([])
  const create = useMutation({
    mutationFn: (title: string) => startGroup(title, ids),
    onSuccess: (group) => {
      select(group.id)
      setIds([])
      void cache.invalidateQueries({ queryKey: listKey })
    },
  })
  const accepted =
    friends.data?.pages
      .flatMap((page) => page.items)
      .filter((row) => row.status === "accepted") ?? []

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const title = new FormData(form).get("title")
    if (typeof title === "string" && title.trim())
      create.mutate(title.trim(), { onSuccess: () => form.reset() })
  }

  return (
    <details className="rounded-md border border-border px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">创建群聊</summary>
      <form onSubmit={submit} className="flex flex-col gap-3 pt-3">
        <AccountField
          id="group-title"
          name="title"
          label="群名称"
          required
          maxLength={80}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">邀请好友</legend>
          {accepted.map(({ peer }) => (
            <label
              key={peer.actorId}
              className="flex items-center gap-2 text-sm"
            >
              <input
                type="checkbox"
                checked={ids.includes(peer.actorId)}
                disabled={ids.length >= 63 && !ids.includes(peer.actorId)}
                onChange={(event) => {
                  const checked = event.target.checked
                  setIds((value) =>
                    checked
                      ? [...value, peer.actorId]
                      : value.filter((id) => id !== peer.actorId),
                  )
                }}
              />
              {peer.name}
            </label>
          ))}
          {friends.hasNextPage && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void friends.fetchNextPage()}
            >
              更多可选好友
            </Button>
          )}
        </fieldset>
        <Button type="submit" disabled={create.isPending}>
          创建群聊
        </Button>
        {create.isError && (
          <p role="alert" className="text-sm text-destructive">
            无法创建群聊，请检查邀请名单。
          </p>
        )}
      </form>
    </details>
  )
}

export function GroupMembers({
  detail,
  actorId,
}: {
  detail: ConversationDetail
  actorId: string
}) {
  const client = useQueryClient()
  const friends = useFriends()
  const { conversation, members } = detail
  const role = members.find((member) => member.actorId === actorId)?.role
  const change = useMutation({
    mutationFn: ({
      id,
      action,
    }: {
      id: string
      action: "invite" | "remove" | "admin" | "member"
    }) => changeMember(conversation.id, id, action),
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: detailKey(conversation.id) }),
  })
  const eligible =
    friends.data?.pages
      .flatMap((page) => page.items)
      .filter(
        (row) =>
          row.status === "accepted" &&
          !members.some((member) => member.actorId === row.peer.actorId),
      ) ?? []

  return (
    <details className="border-b border-border px-5 py-3">
      <summary className="cursor-pointer text-sm font-medium">
        群成员（{members.length}）
      </summary>
      <ul className="flex flex-col gap-2 pt-3">
        {members.map((member) => (
          <li
            key={member.actorId}
            className="flex flex-wrap items-center gap-2 text-sm"
          >
            <span>
              {member.name} · {labels[member.role]}
            </span>
            {role === "owner" && member.role !== "owner" && (
              <Button
                size="sm"
                variant="outline"
                disabled={change.isPending}
                onClick={() =>
                  change.mutate({
                    id: member.actorId,
                    action: member.role === "admin" ? "member" : "admin",
                  })
                }
              >
                {member.role === "admin" ? "取消管理员" : "设为管理员"}
              </Button>
            )}
            {((role === "owner" && member.role !== "owner") ||
              (role === "admin" && member.role === "member")) && (
              <Button
                size="sm"
                variant="outline"
                disabled={change.isPending}
                onClick={() =>
                  change.mutate({ id: member.actorId, action: "remove" })
                }
              >
                移除 {member.name}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {(role === "owner" || role === "admin") && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const value = new FormData(event.currentTarget).get("invite")
            if (typeof value === "string" && value)
              change.mutate({ id: value, action: "invite" })
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            邀请好友
            <select
              name="invite"
              required
              className="rounded-md border border-input bg-card p-2"
            >
              <option value="">选择好友</option>
              {eligible.map(({ peer }) => (
                <option value={peer.actorId} key={peer.actorId}>
                  {peer.name}
                </option>
              ))}
            </select>
          </label>
          <Button
            type="submit"
            size="sm"
            disabled={change.isPending || !eligible.length}
          >
            邀请
          </Button>
          {friends.hasNextPage && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void friends.fetchNextPage()}
            >
              更多可邀请好友
            </Button>
          )}
        </form>
      )}
      {change.isError && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          成员操作失败，请检查权限和人数。
        </p>
      )}
    </details>
  )
}
