"use client"

import { directInputSchema } from "@flockai/protocol"
import { ImRequestError, listConversations, startDirect } from "@flockai/sdk"
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import { Dialog } from "radix-ui"
import { type FormEvent, type ReactNode, useState } from "react"
import {
  IconBot,
  IconChat,
  IconChevronRight,
  IconPlus,
  IconSearch,
  IconSparkles,
  IconUsers,
  IconUserPlus,
  IconX,
} from "@/components/icons"
import { Button } from "@/components/ui/button"
import { AccountField } from "@/features/auth/account-field"
import { cn } from "@/lib/utils"
import { AgentPanel, avatarMarks } from "./agent-panel"
import { useChatState } from "./chat-state"
import { CreateGroup } from "./group-controls"
import { listKey } from "./history"

const filters = [
  { value: "all", label: "全部" },
  { value: "unread", label: "未读" },
  { value: "direct", label: "私聊" },
  { value: "group", label: "群聊" },
] as const

type Filter = (typeof filters)[number]["value"]

function formatActivity(iso: string) {
  const date = new Date(iso)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  if (sameDay) {
    return new Intl.DateTimeFormat("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date)
  }
  const diffDays = Math.floor(
    (new Date(now.toDateString()).getTime() -
      new Date(date.toDateString()).getTime()) /
      86_400_000,
  )
  if (diffDays >= 1 && diffDays < 7) {
    return new Intl.DateTimeFormat("zh-CN", { weekday: "short" }).format(date)
  }
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    year: "2-digit",
  }).format(date)
}

const agentAvatarStyle = {
  orbit: "bg-[#e3effd] text-[#2a62c9] dark:bg-[#1b2c44]",
  spark: "bg-[#f3e8fd] text-[#7b3fe4] dark:bg-[#2c203f]",
  leaf: "bg-[#e2f6ec] text-[#087c45] dark:bg-[#193528]",
} as const

export function avatarStyleFor(title: string) {
  const palette = [
    "bg-[#e3effd] text-[#2a62c9] dark:bg-[#1b2c44] dark:text-[#8ab4f8]",
    "bg-[#fdeee4] text-[#c2582a] dark:bg-[#3a251b] dark:text-[#f0a37e]",
    "bg-[#eef6dd] text-[#5b7d16] dark:bg-[#273518] dark:text-[#b8d878]",
    "bg-[#f3e8fd] text-[#7b3fe4] dark:bg-[#2c203f] dark:text-[#c4a3f7]",
    "bg-[#e2f6ec] text-[#087c45] dark:bg-[#193528] dark:text-[#6fd39c]",
    "bg-[#fce8f0] text-[#c23b74] dark:bg-[#381f2b] dark:text-[#f092b8]",
  ]
  let hash = 0
  for (const ch of title) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return palette[hash % palette.length]
}

export function ConversationList({
  name,
  statusSlot,
}: {
  name: string
  statusSlot?: ReactNode
}) {
  const client = useQueryClient()
  const selected = useChatState((store) => store.selected)
  const select = useChatState((store) => store.select)
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [creating, setCreating] = useState(false)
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
    create.mutate(input.data.peerActorId, {
      onSuccess: () => setCreating(false),
    })
  }

  const conversations = list.data?.pages.flatMap((page) => page.items) ?? []
  if (
    create.data &&
    !conversations.some((item) => item.id === create.data?.id)
  ) {
    conversations.unshift(create.data)
  }
  const nameQuery = query.trim().toLowerCase()
  const visible = conversations.filter((item) => {
    const title = item.type === "direct" ? item.peer.name : item.title
    const matchesFilter =
      filter === "all" ||
      (filter === "unread" ? (item.unreadCount ?? 0) > 0 : item.type === filter)
    return matchesFilter && title.toLowerCase().includes(nameQuery)
  })

  const filtering = filter !== "all" || nameQuery.length > 0

  return (
    <aside
      aria-label="会话列表"
      className="glass-pane flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-[24px]"
    >
      <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-3">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-bold tracking-tight text-ink">
            {name}
          </h2>
          <p className="text-xs font-medium text-subtle">会话</p>
        </div>
        <Dialog.Root open={creating} onOpenChange={setCreating}>
          <Dialog.Trigger asChild>
            <button
              type="button"
              aria-label="新建会话"
              title="新建会话"
              onClick={() => setError("")}
              className="grid size-10 shrink-0 place-items-center rounded-full bg-mint-soft text-brand-text shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] transition-all hover:bg-mint-strong hover:shadow-md focus-visible:ring-4 focus-visible:ring-ring/20 focus-visible:outline-none active:scale-95"
            >
              <IconPlus className="size-5" />
            </button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-20 bg-[var(--scrim)] backdrop-blur-[3px]" />
            <Dialog.Content className="popover-surface fixed top-1/2 left-1/2 z-30 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto rounded-[28px] p-6 outline-none sm:p-7">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <Dialog.Title className="text-xl font-bold text-ink">
                    新建会话
                  </Dialog.Title>
                  <Dialog.Description className="mt-1 text-sm text-subtle">
                    通过 Actor ID 发起私聊、邀请好友建群，或配置你的专属 Agent。
                  </Dialog.Description>
                </div>
                <Dialog.Close asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="关闭"
                  >
                    <IconX className="size-5" />
                  </Button>
                </Dialog.Close>
              </div>

              <div className="flex flex-col gap-3">
                <details
                  name="conversation-kind"
                  className="group rounded-2xl border border-line-soft bg-surface transition-colors open:border-mint-strong open:bg-mint/40"
                >
                  <summary className="flex cursor-pointer items-center gap-3 rounded-2xl px-4 py-3.5 text-sm font-semibold text-ink select-none focus-visible:outline-2 focus-visible:outline-ring">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-mint-soft text-brand-text">
                      <IconUserPlus className="size-[18px]" />
                    </span>
                    <span className="flex-1">通过 Actor ID 发起私聊</span>
                    <IconChevronRight className="size-4 text-quiet transition-transform group-open:rotate-90" />
                  </summary>
                  <form
                    onSubmit={submit}
                    className="flex flex-col gap-3 border-t border-line-soft px-4 pt-4 pb-4"
                  >
                    <AccountField
                      id="peer-actor"
                      label="对方的 Actor ID"
                      name="peer"
                      maxLength={36}
                      required
                      autoComplete="off"
                    />
                    <Button
                      type="submit"
                      disabled={!list.isFetched || create.isPending}
                      className="self-end"
                    >
                      发起私聊
                    </Button>
                    {error && (
                      <p role="alert" className="text-sm text-destructive">
                        {error}
                      </p>
                    )}
                  </form>
                </details>

                <CreateGroup onCreated={() => setCreating(false)} />

                <details
                  name="conversation-kind"
                  className="group rounded-2xl border border-line-soft bg-surface transition-colors open:border-mint-strong open:bg-mint/40"
                >
                  <summary className="flex cursor-pointer items-center gap-3 rounded-2xl px-4 py-3.5 text-sm font-semibold text-ink select-none focus-visible:outline-2 focus-visible:outline-ring">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-mint-soft text-brand-text">
                      <IconSparkles className="size-[18px]" />
                    </span>
                    <span className="flex-1">Agent 私聊</span>
                    <IconChevronRight className="size-4 text-quiet transition-transform group-open:rotate-90" />
                  </summary>
                  <div className="border-t border-line-soft px-4 pb-4">
                    <AgentPanel onOpen={() => setCreating(false)} />
                  </div>
                </details>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>

      <div className="flex flex-col gap-3 px-4 pb-3">
        <div className="relative">
          <label htmlFor="conversation-search" className="sr-only">
            筛选已加载会话
          </label>
          <IconSearch
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-quiet"
          />
          <input
            id="conversation-search"
            type="search"
            placeholder="搜索会话"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            className="h-10 w-full rounded-full border border-transparent bg-fill-soft pr-4 pl-10 text-sm text-ink outline-none transition-all placeholder:text-subtle focus:border-primary/30 focus:bg-surface focus:ring-4 focus:ring-ring/12"
          />
        </div>
        <fieldset className="flex min-w-0 items-center gap-1.5 overflow-x-auto">
          <legend className="sr-only">会话筛选条件</legend>
          {filters.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={cn(
                "shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-all",
                filter === value
                  ? "bg-mint-soft text-brand-text"
                  : "text-subtle hover:bg-fill-soft hover:text-ink",
              )}
            >
              {label}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="flex items-center justify-between px-5 py-1.5 text-xs font-semibold text-subtle">
        <span className="flex items-center gap-1.5">
          <IconChat className="size-3.5" />
          {filter === "unread"
            ? "未读会话"
            : filter === "direct"
              ? "私聊"
              : filter === "group"
                ? "群聊"
                : "对话"}
          <span className="text-quiet">· {visible.length}</span>
        </span>
        {filtering && (
          <span className="text-[11px] font-normal text-quiet">
            仅筛选已加载
          </span>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2.5 py-2">
        {list.isPending && (
          <div className="flex flex-col gap-2 p-2">
            {[0, 1, 2].map((n) => (
              <div
                key={n}
                className="flex animate-pulse items-center gap-3 rounded-2xl p-2.5"
              >
                <div className="size-12 rounded-full bg-fill-soft" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-2/3 rounded bg-fill-soft" />
                  <div className="h-3 w-1/3 rounded bg-fill-soft" />
                </div>
              </div>
            ))}
          </div>
        )}
        {list.isError && (
          <Button
            variant="outline"
            onClick={() => void list.refetch()}
            className="self-center"
          >
            重新加载会话
          </Button>
        )}
        {list.isSuccess && visible.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-fill-soft text-quiet">
              <IconChat className="size-5" />
            </span>
            <p className="text-sm text-subtle">
              {conversations.length === 0
                ? "还没有会话。"
                : "当前没有符合条件的会话。"}
            </p>
            {conversations.length === 0 && (
              <p className="text-xs text-quiet">
                点击右上角 + 发起私聊或创建群聊
              </p>
            )}
          </div>
        )}
        {visible.map((item) => {
          const title = item.type === "direct" ? item.peer.name : item.title
          const active = selected === item.id
          const agent = item.type === "direct" ? item.peer.agent : undefined
          return (
            <button
              key={item.id}
              type="button"
              aria-label={title}
              aria-pressed={active}
              onClick={() => select(item.id)}
              className={cn(
                "group flex w-full min-w-0 items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-all duration-150",
                active
                  ? "bg-mint-soft shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
                  : "hover:bg-fill-soft/80",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "relative grid size-12 shrink-0 place-items-center rounded-full text-base font-bold",
                  item.type === "group"
                    ? "bg-mint-soft text-brand-text"
                    : agent
                      ? agentAvatarStyle[agent.avatar]
                      : avatarStyleFor(title),
                )}
              >
                {item.type === "group" ? (
                  <IconUsers className="size-6" />
                ) : agent ? (
                  <span className="text-lg">{avatarMarks[agent.avatar]}</span>
                ) : (
                  (Array.from(title.trim())[0] ?? "·")
                )}
                {agent && (
                  <span className="absolute -right-0.5 -bottom-0.5 grid size-5 place-items-center rounded-full bg-primary text-white ring-[2.5px] ring-surface">
                    <IconBot className="size-3" />
                  </span>
                )}
              </span>

              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={cn(
                      "truncate text-[15px] text-ink",
                      active || item.unreadCount
                        ? "font-bold"
                        : "font-semibold",
                    )}
                  >
                    {title}
                  </span>
                  {agent && (
                    <span className="shrink-0 rounded bg-mint-soft px-1 py-0.5 text-[10px] font-semibold text-brand-text">
                      AI
                    </span>
                  )}
                </span>
                <span className="truncate text-xs text-subtle">
                  {item.type === "group"
                    ? item.agentCount
                      ? `群聊 · 含 ${item.agentCount} 个 Agent`
                      : "群聊"
                    : agent
                      ? "AI 私聊"
                      : "私聊"}
                </span>
              </span>

              <span className="flex shrink-0 flex-col items-end gap-1.5">
                {item.lastActivityAt && (
                  <time
                    dateTime={item.lastActivityAt}
                    aria-hidden="true"
                    className="text-[11px] text-subtle"
                  >
                    {formatActivity(item.lastActivityAt)}
                  </time>
                )}
                {!!item.unreadCount && (
                  <span
                    aria-hidden="true"
                    className="min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] font-semibold leading-5 text-white"
                  >
                    {item.unreadCount > 99 ? "99+" : item.unreadCount}
                  </span>
                )}
              </span>
            </button>
          )
        })}
        {list.hasNextPage && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-1 self-center text-brand-text"
            onClick={() => void list.fetchNextPage()}
            disabled={list.isFetchingNextPage}
          >
            {list.isFetchingNextPage ? "加载中…" : "更多会话"}
          </Button>
        )}
      </div>

      {statusSlot && (
        <div className="border-t border-line-soft px-4 py-2.5">
          {statusSlot}
        </div>
      )}
    </aside>
  )
}
