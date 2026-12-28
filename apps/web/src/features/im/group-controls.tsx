"use client"

import type { ConversationDetail } from "@flockai/protocol"
import { agentDirectory, changeMember, startGroup } from "@flockai/sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { IconBot, IconChevronRight, IconUsers } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { AccountField } from "@/features/auth/account-field"
import { avatarBadgeClass, avatarMarks, directoryKey } from "./agent-panel"
import { useChatState } from "./chat-state"
import { useFriends } from "./contacts"
import { detailKey, listKey } from "./history"

const labels = { owner: "群主", admin: "管理员", member: "成员" }

export const groupAgentNotice =
  "Agent 被明确 @ 时，会读取触发消息以及其和你在群内可见范围内的近期上下文并发送给模型供应商；回复对全体群成员可见。Agent 只能由它的所有者添加进本群。"

export function useAgentDirectoryQuery(enabled = true) {
  return useQuery({
    queryKey: directoryKey,
    enabled,
    queryFn: ({ signal }) => agentDirectory(signal),
  })
}

export function CreateGroup({ onCreated }: { onCreated: () => void }) {
  const friends = useFriends()
  const agents = useAgentDirectoryQuery()
  const cache = useQueryClient()
  const select = useChatState((store) => store.select)
  const [ids, setIds] = useState<string[]>([])
  const [agentIds, setAgentIds] = useState<string[]>([])
  const [noticeAccepted, setNoticeAccepted] = useState(false)
  const create = useMutation({
    mutationFn: (title: string) =>
      startGroup(title, ids, agentIds, noticeAccepted),
    onSuccess: (group) => {
      select(group.id)
      setIds([])
      setAgentIds([])
      setNoticeAccepted(false)
      onCreated()
      void cache.invalidateQueries({ queryKey: listKey })
    },
  })
  const accepted =
    friends.data?.pages
      .flatMap((page) => page.items)
      .filter((row) => row.status === "accepted") ?? []
  const ownAgents = (agents.data?.items ?? []).filter((agent) => agent.enabled)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const title = new FormData(form).get("title")
    if (typeof title === "string" && title.trim())
      create.mutate(title.trim(), { onSuccess: () => form.reset() })
  }

  return (
    <details
      name="conversation-kind"
      className="group rounded-2xl border border-line-soft bg-surface transition-colors open:border-mint-strong open:bg-mint/40"
    >
      <summary className="flex cursor-pointer items-center gap-3 rounded-2xl px-4 py-3.5 text-sm font-semibold text-ink select-none focus-visible:outline-2 focus-visible:outline-ring">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-mint-soft text-brand-text">
          <IconUsers className="size-[18px]" />
        </span>
        <span className="flex-1">创建群聊</span>
        <IconChevronRight className="size-4 text-quiet transition-transform group-open:rotate-90" />
      </summary>
      <form
        onSubmit={submit}
        className="flex flex-col gap-4 border-t border-line-soft px-4 pt-4 pb-4"
      >
        <AccountField
          id="group-title"
          name="title"
          label="群名称"
          required
          maxLength={80}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold text-ink">
            邀请好友
          </legend>
          <div className="flex max-h-44 flex-col gap-1 overflow-y-auto rounded-xl border border-line-soft bg-surface p-2">
            {accepted.map(({ peer }) => (
              <label
                key={peer.actorId}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-ink hover:bg-fill-soft"
              >
                <input
                  type="checkbox"
                  className="size-4 accent-[#087c45]"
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
            {!accepted.length && !friends.isPending && (
              <p className="px-2 py-1 text-xs text-subtle">
                暂无已接受的好友，可先在联系人页添加好友。
              </p>
            )}
          </div>
          {friends.hasNextPage && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="self-start"
              onClick={() => void friends.fetchNextPage()}
            >
              更多可选好友
            </Button>
          )}
        </fieldset>
        {ownAgents.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-ink">
              <IconBot className="size-4 text-brand-text" />
              我的 Agent（可选）
            </legend>
            <div className="flex max-h-36 flex-col gap-1 overflow-y-auto rounded-xl border border-line-soft bg-surface p-2">
              {ownAgents.map((agent) => (
                <label
                  key={agent.id}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm text-ink hover:bg-fill-soft"
                >
                  <input
                    type="checkbox"
                    aria-label={agent.name}
                    className="size-4 accent-[#087c45]"
                    checked={agentIds.includes(agent.actorId)}
                    onChange={(event) => {
                      const checked = event.target.checked
                      setAgentIds((value) =>
                        checked
                          ? [...value, agent.actorId]
                          : value.filter((id) => id !== agent.actorId),
                      )
                    }}
                  />
                  <span
                    aria-hidden="true"
                    className={`grid size-6 place-items-center rounded-full text-xs ${avatarBadgeClass[agent.avatar]}`}
                  >
                    {avatarMarks[agent.avatar]}
                  </span>
                  <span>{agent.name}</span>
                  <span className="rounded bg-mint-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand-text">
                    AI
                  </span>
                </label>
              ))}
            </div>
            {agentIds.length > 0 && (
              <div className="rounded-xl bg-mint/45 p-3 text-xs leading-relaxed text-subtle">
                <p>{groupAgentNotice}</p>
                <label className="mt-2 flex cursor-pointer items-center gap-2 font-semibold text-ink">
                  <input
                    type="checkbox"
                    aria-label="确认群 Agent 数据告知"
                    className="size-4 accent-[#087c45]"
                    checked={noticeAccepted}
                    onChange={(event) =>
                      setNoticeAccepted(event.target.checked)
                    }
                  />
                  我已了解群内 AI 数据处理范围
                </label>
              </div>
            )}
          </fieldset>
        )}
        <Button
          type="submit"
          disabled={
            create.isPending || (agentIds.length > 0 && !noticeAccepted)
          }
          className="self-end"
        >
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
  const agents = useAgentDirectoryQuery()
  const { conversation, members } = detail
  const role = members.find((member) => member.actorId === actorId)?.role
  const change = useMutation({
    mutationFn: ({
      id,
      action,
      notice,
    }: {
      id: string
      action: "invite" | "remove" | "admin" | "member"
      notice?: boolean
    }) =>
      changeMember(conversation.id, id, action, {
        agentDataNoticeAccepted: notice,
      }),
    onSuccess: () => {
      setSelectedAgent("")
      setNoticeAccepted(false)
      void client.invalidateQueries({ queryKey: detailKey(conversation.id) })
      void client.invalidateQueries({ queryKey: listKey })
    },
  })
  const [selectedAgent, setSelectedAgent] = useState("")
  const [noticeAccepted, setNoticeAccepted] = useState(false)
  const eligible =
    friends.data?.pages
      .flatMap((page) => page.items)
      .filter(
        (row) =>
          row.status === "accepted" &&
          !members.some((member) => member.actorId === row.peer.actorId),
      ) ?? []
  const eligibleAgents = (agents.data?.items ?? []).filter(
    (agent) =>
      agent.enabled &&
      !members.some((member) => member.actorId === agent.actorId),
  )

  return (
    <details className="group rounded-2xl border border-line-soft bg-surface">
      <summary className="flex cursor-pointer items-center justify-between rounded-2xl px-4 py-3 text-sm font-semibold text-ink select-none focus-visible:outline-2 focus-visible:outline-ring">
        <span>群成员（{members.length}）</span>
        <IconChevronRight className="size-4 text-quiet transition-transform group-open:rotate-90" />
      </summary>
      <div className="border-t border-line-soft px-3 pt-2 pb-3">
        <ul className="flex flex-col gap-1">
          {members.map((member) => (
            <li
              key={member.actorId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-2 py-2 text-sm"
            >
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${
                    member.agent
                      ? avatarBadgeClass[member.agent.avatar]
                      : "bg-mint-soft text-brand-text"
                  }`}
                >
                  {member.agent
                    ? avatarMarks[member.agent.avatar]
                    : (Array.from(member.name)[0] ?? "·")}
                </span>
                <span className="text-ink">
                  {member.name} · {member.agent ? "Agent" : labels[member.role]}
                </span>
                {member.agent && (
                  <span className="rounded bg-mint-soft px-1 py-0.5 text-[10px] font-semibold text-brand-text">
                    AI
                  </span>
                )}
                {member.agent && !member.agent.enabled && (
                  <span className="text-xs text-subtle">已归档</span>
                )}
              </span>
              <span className="flex flex-wrap gap-1.5">
                {!member.agent &&
                  role === "owner" &&
                  member.role !== "owner" && (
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
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    disabled={change.isPending}
                    onClick={() =>
                      change.mutate({ id: member.actorId, action: "remove" })
                    }
                  >
                    移除 {member.name}
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
        {(role === "owner" || role === "admin") && (
          <form
            className="mt-3 flex flex-wrap items-end gap-2 border-t border-line-soft pt-3"
            onSubmit={(event) => {
              event.preventDefault()
              const value = new FormData(event.currentTarget).get("invite")
              if (typeof value === "string" && value)
                change.mutate({ id: value, action: "invite" })
            }}
          >
            <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-xs font-semibold text-subtle">
              邀请好友
              <select
                name="invite"
                required
                className="h-9 w-full rounded-xl border border-input bg-surface px-2.5 text-sm text-ink"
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
                size="xs"
                variant="outline"
                onClick={() => void friends.fetchNextPage()}
              >
                更多可邀请好友
              </Button>
            )}
          </form>
        )}
        {eligibleAgents.length > 0 && (
          <form
            className="mt-3 flex flex-col gap-2.5 border-t border-line-soft pt-3"
            onSubmit={(event) => {
              event.preventDefault()
              if (selectedAgent && noticeAccepted)
                change.mutate({
                  id: selectedAgent,
                  action: "invite",
                  notice: true,
                })
            }}
          >
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-subtle">
              邀请我的 Agent
              <select
                aria-label="选择我的 Agent"
                value={selectedAgent}
                onChange={(event) => {
                  setSelectedAgent(event.target.value)
                  setNoticeAccepted(false)
                }}
                className="h-9 w-full rounded-xl border border-input bg-surface px-2.5 text-sm text-ink"
              >
                <option value="">选择我的 Agent</option>
                {eligibleAgents.map((agent) => (
                  <option value={agent.actorId} key={agent.actorId}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </label>
            {selectedAgent && (
              <div className="rounded-xl bg-mint/40 p-2.5 text-xs leading-relaxed text-subtle">
                <p>{groupAgentNotice}</p>
                <label className="mt-2 flex cursor-pointer items-center gap-2 font-semibold text-ink">
                  <input
                    type="checkbox"
                    aria-label="确认群 Agent 数据告知"
                    className="size-4 accent-[#087c45]"
                    checked={noticeAccepted}
                    onChange={(event) =>
                      setNoticeAccepted(event.target.checked)
                    }
                  />
                  我已了解群内 AI 数据处理范围
                </label>
              </div>
            )}
            <Button
              type="submit"
              size="sm"
              className="self-end"
              disabled={change.isPending || !selectedAgent || !noticeAccepted}
            >
              添加 Agent
            </Button>
          </form>
        )}
        {change.isError && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            成员操作失败，请检查权限、Agent 状态和人数。
          </p>
        )}
      </div>
    </details>
  )
}
