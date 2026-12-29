"use client"

import type { ConversationDetail } from "@flockai/protocol"
import { agentDirectory, changeMember, startGroup } from "@flockai/sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { Avatar } from "@/components/avatar"
import { IconBot, IconChevronRight, IconUsers, IconX } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { fill, zhCN } from "@/lib/i18n/zh-cn"
import { directoryKey } from "./agent-panel"
import { useChatState } from "./chat-state"
import { useFriends } from "./contacts"
import { detailKey, listKey } from "./history"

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
  const [filter, setFilter] = useState("")
  const [title, setTitle] = useState("")
  const create = useMutation({
    mutationFn: (name: string) =>
      startGroup(name, ids, agentIds, noticeAccepted),
    onSuccess: (group) => {
      select(group.id)
      setIds([])
      setAgentIds([])
      setNoticeAccepted(false)
      setTitle("")
      setFilter("")
      onCreated()
      void cache.invalidateQueries({ queryKey: listKey })
    },
  })
  const accepted = (
    friends.data?.pages.flatMap((page) => page.items) ?? []
  ).filter((row) => row.status === "accepted")
  const ownAgents = (agents.data?.items ?? []).filter((agent) => agent.enabled)
  const q = filter.trim().toLowerCase()
  const visibleFriends = accepted.filter(({ peer }) =>
    peer.name.toLowerCase().includes(q),
  )
  const visibleAgents = ownAgents.filter((agent) =>
    agent.name.toLowerCase().includes(q),
  )
  const totalSelected = ids.length + agentIds.length
  const selectedNames = [
    ...ids.map((id) => ({
      id,
      name: accepted.find(({ peer }) => peer.actorId === id)?.peer.name ?? id,
    })),
    ...agentIds.map((id) => ({
      id,
      name: ownAgents.find((agent) => agent.actorId === id)?.name ?? id,
    })),
  ]

  function removeSelected(id: string) {
    setIds((value) => value.filter((item) => item !== id))
    setAgentIds((value) => value.filter((item) => item !== id))
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = title.trim()
    if (name) create.mutate(name)
  }

  return (
    <details
      name="conversation-kind"
      className="group rounded-xl border border-line-soft bg-surface open:border-primary/30"
    >
      <summary className="flex cursor-pointer items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold text-ink select-none">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-mint text-brand-text">
          <IconUsers className="size-4" />
        </span>
        <span className="flex-1">{zhCN.conversation.createGroup}</span>
        <IconChevronRight className="size-4 text-quiet transition-transform group-open:rotate-90" />
      </summary>
      <form onSubmit={submit} className="border-t border-line-soft p-4">
        <div className="grid gap-4 sm:grid-cols-[1.15fr_1fr]">
          <div className="flex min-w-0 flex-col gap-3">
            <input
              type="search"
              aria-label={zhCN.conversation.groupSearchPlaceholder}
              placeholder={zhCN.conversation.groupSearchPlaceholder}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              className="h-9 w-full rounded-lg border border-input bg-inset px-3 text-xs text-ink outline-none focus:border-primary"
            />
            <div className="max-h-64 min-h-40 overflow-y-auto rounded-lg border border-line-soft bg-surface p-1.5">
              {visibleAgents.length > 0 && (
                <p className="px-2 pt-1 pb-1 text-[11px] font-semibold text-subtle">
                  {zhCN.agents.pageTitle} · {visibleAgents.length}
                </p>
              )}
              {visibleAgents.map((agent) => (
                <label
                  key={agent.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-ink hover:bg-inset"
                >
                  <input
                    type="checkbox"
                    aria-label={agent.name}
                    className="size-4 shrink-0 accent-primary"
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
                  <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                  <span className="rounded bg-mint px-1.5 py-0.5 text-[10px] font-semibold text-brand-text">
                    {zhCN.conversation.agentBadge}
                  </span>
                </label>
              ))}
              <p className="px-2 pt-1.5 pb-1 text-[11px] font-semibold text-subtle">
                {zhCN.conversation.inviteFriends}
              </p>
              {visibleFriends.map(({ peer }) => (
                <label
                  key={peer.actorId}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-ink hover:bg-inset"
                >
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-primary"
                    checked={ids.includes(peer.actorId)}
                    disabled={
                      ids.length + agentIds.length >= 63 &&
                      !ids.includes(peer.actorId)
                    }
                    onChange={(event) => {
                      const checked = event.target.checked
                      setIds((value) =>
                        checked
                          ? [...value, peer.actorId]
                          : value.filter((id) => id !== peer.actorId),
                      )
                    }}
                  />
                  <span className="truncate">{peer.name}</span>
                </label>
              ))}
              {!visibleFriends.length && !visibleAgents.length && (
                <p className="px-2 py-2 text-xs text-subtle">
                  {zhCN.message.mentionEmpty}
                </p>
              )}
            </div>
            {friends.hasNextPage && (
              <button
                type="button"
                className="self-start text-xs text-brand-text hover:underline"
                onClick={() => void friends.fetchNextPage()}
              >
                {zhCN.conversation.moreFriends}
              </button>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-3 sm:border-l sm:border-line-soft sm:pl-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="group-title"
                className="text-xs font-semibold text-subtle"
              >
                {zhCN.conversation.groupName}
              </label>
              <input
                id="group-title"
                name="title"
                aria-label={zhCN.conversation.groupName}
                placeholder={zhCN.conversation.groupName}
                required
                maxLength={80}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
              />
            </div>

            <div className="flex flex-col gap-2 rounded-lg bg-inset p-3 text-xs">
              <span className="font-medium text-subtle">
                {fill(zhCN.conversation.selectedMembers, {
                  count: totalSelected,
                })}
              </span>
              {selectedNames.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {selectedNames.map((member) => (
                    <span
                      key={member.id}
                      className="inline-flex items-center gap-1 rounded-md bg-surface px-2 py-1 text-xs text-ink"
                    >
                      <span className="max-w-28 truncate">{member.name}</span>
                      <button
                        type="button"
                        aria-label={fill(
                          zhCN.conversation.removeSelectedMember,
                          { name: member.name },
                        )}
                        onClick={() => removeSelected(member.id)}
                        className="grid size-4 place-items-center rounded text-subtle hover:bg-mint hover:text-ink"
                      >
                        <IconX className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <span className="text-subtle">
                  {zhCN.conversation.inviteFriends}
                </span>
              )}
            </div>

            {agentIds.length > 0 && (
              <div className="rounded-lg bg-mint/60 p-3 text-xs leading-relaxed text-subtle">
                <p>{zhCN.conversation.agentNoticeShort}</p>
                <label className="mt-2 flex cursor-pointer items-center gap-2 font-semibold text-ink">
                  <input
                    type="checkbox"
                    aria-label={zhCN.conversation.confirmAgentNotice}
                    className="size-4 accent-primary"
                    checked={noticeAccepted}
                    onChange={(event) =>
                      setNoticeAccepted(event.target.checked)
                    }
                  />
                  {zhCN.conversation.acceptAgentNotice}
                </label>
              </div>
            )}
            <Button
              type="submit"
              className="self-end rounded-lg"
              disabled={
                create.isPending ||
                !title.trim() ||
                (agentIds.length > 0 && !noticeAccepted)
              }
            >
              {zhCN.conversation.createSubmit}
            </Button>
            {create.isError && (
              <p role="alert" className="text-xs text-destructive">
                {zhCN.conversation.createFailed}
              </p>
            )}
          </div>
        </div>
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
  const [memberQuery, setMemberQuery] = useState("")
  const [selectedAgent, setSelectedAgent] = useState("")
  const [noticeAccepted, setNoticeAccepted] = useState(false)
  const invitePolicy =
    conversation.type === "group"
      ? (conversation.invitePolicy ?? "admins")
      : "admins"
  const canInviteHumans =
    role === "owner" || role === "admin" || invitePolicy === "all"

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
      void client.invalidateQueries({
        queryKey: detailKey(conversation.id),
      })
      void client.invalidateQueries({ queryKey: listKey })
    },
  })

  const agentMembers = members.filter((m) => m.agent)
  const humanMembers = members.filter((m) => !m.agent)
  const q = memberQuery.trim().toLowerCase()
  const match = (name: string) => name.toLowerCase().includes(q)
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

  const labels = {
    owner: zhCN.conversation.ownerBadge,
    admin: zhCN.conversation.adminBadge,
    member: zhCN.conversation.roleMember,
  } as const

  function renderRow(member: ConversationDetail["members"][number]) {
    const roleText = member.agent
      ? zhCN.conversation.agentBadge
      : labels[member.role]
    return (
      <li
        key={member.actorId}
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-2 text-sm hover:bg-inset"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar
            name={member.name}
            image={member.image}
            isAgent={!!member.agent}
            size="xs"
          />
          <span className="min-w-0 text-ink">
            <span className="break-all">{member.name}</span>
            <span className="text-xs text-subtle"> · {roleText}</span>
            {member.agent && !member.agent.enabled && (
              <span className="ml-1 text-xs text-subtle">
                （{zhCN.conversation.archivedShort}）
              </span>
            )}
          </span>
        </span>
        <span className="flex flex-wrap gap-1">
          {!member.agent && role === "owner" && member.role !== "owner" && (
            <Button
              size="xs"
              variant="outline"
              className="rounded-md"
              disabled={change.isPending}
              onClick={() =>
                change.mutate({
                  id: member.actorId,
                  action: member.role === "admin" ? "member" : "admin",
                })
              }
            >
              {member.role === "admin"
                ? zhCN.conversation.unsetAdmin
                : zhCN.conversation.setAdmin}
            </Button>
          )}
          {((role === "owner" && member.role !== "owner") ||
            (role === "admin" && member.role === "member")) && (
            <Button
              size="xs"
              variant="ghost"
              className="rounded-md text-destructive hover:text-destructive"
              disabled={change.isPending}
              aria-label={fill(zhCN.conversation.removeMember, {
                name: member.name,
              })}
              onClick={() =>
                change.mutate({ id: member.actorId, action: "remove" })
              }
            >
              {zhCN.common.remove}
            </Button>
          )}
        </span>
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <section aria-label={zhCN.conversation.groupMembersTitle}>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">
            {zhCN.conversation.groupMembersTitle}（{members.length}）
          </h3>
        </div>
        <input
          type="search"
          aria-label={zhCN.conversation.searchGroupMembers}
          placeholder={zhCN.conversation.searchGroupMembers}
          value={memberQuery}
          onChange={(event) => setMemberQuery(event.target.value)}
          className="mb-2.5 h-9 w-full rounded-lg border border-input bg-inset px-3 text-xs text-ink outline-none focus:border-primary"
        />
        {agentMembers.length > 0 && (
          <div className="mb-3">
            <p className="mb-1 px-2 text-xs font-semibold text-subtle">
              {fill(zhCN.conversation.memberAgentsGroup, {
                count: agentMembers.length,
              })}
            </p>
            <ul className="flex flex-col gap-0.5">
              {agentMembers.filter((m) => match(m.name)).map(renderRow)}
            </ul>
          </div>
        )}
        <div>
          <p className="mb-1 px-2 text-xs font-semibold text-subtle">
            {fill(zhCN.conversation.memberHumansGroup, {
              count: humanMembers.length,
            })}
          </p>
          <ul className="flex flex-col gap-0.5">
            {humanMembers.filter((m) => match(m.name)).map(renderRow)}
          </ul>
        </div>
      </section>

      {canInviteHumans && (
        <form
          className="flex flex-wrap items-end gap-2 border-t border-line-soft pt-3"
          onSubmit={(event) => {
            event.preventDefault()
            const value = new FormData(event.currentTarget).get("invite")
            if (typeof value === "string" && value)
              change.mutate({ id: value, action: "invite" })
          }}
        >
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-semibold text-subtle">
            {zhCN.conversation.inviteFriends}
            <select
              name="invite"
              required
              className="h-9 w-full rounded-lg border border-input bg-surface px-2 text-sm text-ink"
            >
              <option value="">{zhCN.conversation.selectFriendOption}</option>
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
            className="rounded-lg"
            disabled={change.isPending || !eligible.length}
          >
            {zhCN.conversation.inviteButton}
          </Button>
          {friends.hasNextPage && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => void friends.fetchNextPage()}
            >
              {zhCN.conversation.inviteMoreFriends}
            </Button>
          )}
        </form>
      )}

      {eligibleAgents.length > 0 && (
        <form
          className="flex flex-col gap-2.5 border-t border-line-soft pt-3"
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
          <label className="flex flex-col gap-1 text-xs font-semibold text-subtle">
            {zhCN.conversation.myAgentsInviteLabel}
            <select
              aria-label={zhCN.conversation.selectMyAgent}
              value={selectedAgent}
              onChange={(event) => {
                setSelectedAgent(event.target.value)
                setNoticeAccepted(false)
              }}
              className="h-9 w-full rounded-lg border border-input bg-surface px-2 text-sm text-ink"
            >
              <option value="">{zhCN.conversation.inviteAgentOption}</option>
              {eligibleAgents.map((agent) => (
                <option value={agent.actorId} key={agent.actorId}>
                  {agent.name}
                </option>
              ))}
            </select>
          </label>
          {selectedAgent && (
            <div className="rounded-lg bg-mint/60 p-2.5 text-xs leading-relaxed text-subtle">
              <p>{zhCN.conversation.agentNoticeShort}</p>
              <label className="mt-2 flex cursor-pointer items-center gap-2 font-semibold text-ink">
                <input
                  type="checkbox"
                  aria-label={zhCN.conversation.confirmAgentNotice}
                  className="size-4 accent-primary"
                  checked={noticeAccepted}
                  onChange={(event) => setNoticeAccepted(event.target.checked)}
                />
                {zhCN.conversation.acceptAgentNotice}
              </label>
            </div>
          )}
          <Button
            type="submit"
            size="sm"
            className="self-end rounded-lg"
            disabled={change.isPending || !selectedAgent || !noticeAccepted}
          >
            {zhCN.conversation.addAgent}
          </Button>
        </form>
      )}
      {change.isError && (
        <p role="alert" className="text-xs text-destructive">
          {zhCN.conversation.memberOpFailed}
        </p>
      )}
    </div>
  )
}

export function GroupMemberStats({ detail }: { detail: ConversationDetail }) {
  const count = detail.members.length
  const agents = detail.members.filter((m) => m.agent).length
  return (
    <span className="flex items-center gap-1 text-xs text-subtle">
      <IconBot className="size-3.5" />
      {agents
        ? fill(zhCN.connection.memberAgentCountLine, {
            count,
            agents,
          })
        : fill(zhCN.connection.memberCountLine, { count })}
    </span>
  )
}
