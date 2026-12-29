"use client"

import { type Conversation, directInputSchema } from "@flockai/protocol"
import {
  attachmentDownloadUrl,
  ImRequestError,
  listConversations,
  searchAllMessages,
  startDirect,
  updateConversationPreferences,
} from "@flockai/sdk"
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { Dialog } from "radix-ui"
import {
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
  useEffect,
  useRef,
  useState,
} from "react"
import { Avatar, GroupAvatar } from "@/components/avatar"
import {
  IconArchive,
  IconBellOff,
  IconChat,
  IconChevronRight,
  IconPin,
  IconPlus,
  IconSearch,
  IconSparkles,
  IconUserPlus,
  IconX,
} from "@/components/icons"
import { Button } from "@/components/ui/button"
import { AccountField } from "@/features/auth/account-field"
import { zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"
import { AgentPanel } from "./agent-panel"
import { useChatState } from "./chat-state"
import { CreateGroup } from "./group-controls"
import { listKey } from "./history"
import { formatActivityLabel } from "./message-utils"

type Filter = "all" | "unread" | "direct" | "group"

function filterOptions(): { value: Filter; label: string }[] {
  return [
    { value: "all", label: zhCN.conversation.all },
    { value: "unread", label: zhCN.conversation.unread },
    { value: "direct", label: zhCN.conversation.direct },
    { value: "group", label: zhCN.conversation.group },
  ]
}

type ContextMenuState = { x: number; y: number; item: Conversation }

export function ConversationList({
  name = zhCN.conversation.listTitle,
  statusSlot,
  actorId,
}: {
  name?: string
  statusSlot?: ReactNode
  actorId?: string
}) {
  const client = useQueryClient()
  const selected = useChatState((store) => store.selected)
  const select = useChatState((store) => store.select)
  const drafts = useChatState((store) => store.drafts)
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [showArchived, setShowArchived] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState("")
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const longPressTimer = useRef<number | null>(null)
  const longPressFired = useRef(false)

  function cancelLongPress() {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current)
      longPressTimer.current = null
    }
  }

  useEffect(
    () => () => {
      if (longPressTimer.current !== null) {
        window.clearTimeout(longPressTimer.current)
      }
    },
    [],
  )

  function startLongPress(event: ReactTouchEvent, item: Conversation) {
    const touch = event.touches[0]
    if (!touch) return
    cancelLongPress()
    longPressFired.current = false
    const x = touch.clientX
    const y = touch.clientY
    longPressTimer.current = window.setTimeout(() => {
      longPressFired.current = true
      setMenu({
        x: Math.min(x + 8, window.innerWidth - 200),
        y: Math.min(y + 8, window.innerHeight - 220),
        item,
      })
    }, 500)
  }

  const list = useInfiniteQuery({
    queryKey: listKey,
    queryFn: ({ pageParam, signal }) =>
      listConversations(undefined, signal, { offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
  })
  const archivedList = useInfiniteQuery({
    queryKey: [...listKey, "archived"] as const,
    enabled: showArchived,
    queryFn: ({ pageParam, signal }) =>
      listConversations(undefined, signal, {
        offset: pageParam,
        archived: true,
      }),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
  })

  const prefs = useMutation({
    mutationFn: ({
      id,
      body,
    }: {
      id: string
      body: Parameters<typeof updateConversationPreferences>[1]
    }) => updateConversationPreferences(id, body),
    onSuccess: (_data, variables) => {
      if (variables.body.archived && selected === variables.id) {
        select(null)
      }
      setMenu(null)
      void client.invalidateQueries({ queryKey: listKey })
    },
  })

  useEffect(() => {
    if (!menu) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null)
    }
    const onDown = (event: MouseEvent) => {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        !menuRef.current.contains(event.target)
      )
        setMenu(null)
    }
    document.addEventListener("keydown", onKey)
    document.addEventListener("mousedown", onDown)
    return () => {
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("mousedown", onDown)
    }
  }, [menu])

  const create = useMutation({
    mutationFn: startDirect,
    onSuccess: (conversation) => {
      select(conversation.id)
      void client.invalidateQueries({ queryKey: listKey })
    },
    onError: (problem) => {
      setError(
        problem instanceof ImRequestError && problem.status === 404
          ? zhCN.conversation.memberIdNotFound
          : zhCN.conversation.startDirectFailed,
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
      setError(zhCN.conversation.memberIdInvalid)
      return
    }
    setError("")
    create.mutate(input.data.peerActorId, {
      onSuccess: () => setCreating(false),
    })
  }

  const conversations = list.data?.pages.flatMap((page) => page.items) ?? []
  const nameQuery = query.trim().toLowerCase()
  const visible = conversations.filter((item) => {
    const title = item.type === "direct" ? item.peer.name : item.title
    const unreadBadge =
      (item.unreadCount ?? 0) > 0 || item.markedUnread === true
    const matchesFilter =
      filter === "all" ||
      (filter === "unread" ? unreadBadge : item.type === filter)
    return matchesFilter && title.toLowerCase().includes(nameQuery)
  })
  const pinnedItems = visible.filter((item) => item.pinned)
  const normalItems = visible.filter((item) => !item.pinned)
  const archivedItems = (
    archivedList.data?.pages.flatMap((page) => page.items) ?? []
  ).filter((item) => {
    const title = item.type === "direct" ? item.peer.name : item.title
    return title.toLowerCase().includes(nameQuery)
  })

  const globalSearchQuery = query.trim()
  const globalMessages = useQuery({
    queryKey: ["im", "global-message-search", globalSearchQuery],
    enabled: globalSearchQuery.length >= 2,
    queryFn: ({ signal }) => searchAllMessages(globalSearchQuery, signal),
  })

  function openMenu(event: ReactMouseEvent, item: Conversation) {
    event.preventDefault()
    const x = Math.min(event.clientX, window.innerWidth - 200)
    const y = Math.min(event.clientY, window.innerHeight - 220)
    setMenu({ x, y, item })
  }

  function renderItem(item: Conversation) {
    const title = item.type === "direct" ? item.peer.name : item.title
    const active = selected === item.id
    const agent = item.type === "direct" ? item.peer.agent : undefined
    const draft = drafts[item.id]?.trim() ?? ""
    const rawPreview = item.lastMessage?.preview ?? ""
    const isGroupSender = item.type === "group" && item.lastMessage?.senderName
    const senderPrefix =
      isGroupSender && item.lastMessage?.senderName
        ? item.lastMessage.senderActorId === actorId
          ? `${zhCN.common.me}：`
          : `${item.lastMessage.senderName}：`
        : ""
    const previewText =
      rawPreview && rawPreview !== zhCN.message.previewRecalled
        ? `${senderPrefix}${rawPreview}`
        : rawPreview || zhCN.conversation.noMessagesYet
    const unreadCount = item.unreadCount ?? 0
    const showUnread = unreadCount > 0 || item.markedUnread
    return (
      <button
        key={item.id}
        type="button"
        aria-label={title}
        aria-pressed={active}
        onClick={() => {
          if (longPressFired.current) {
            longPressFired.current = false
            return
          }
          select(item.id)
        }}
        onContextMenu={(event) => openMenu(event, item)}
        onTouchStart={(event) => startLongPress(event, item)}
        onTouchEnd={cancelLongPress}
        onTouchMove={cancelLongPress}
        onTouchCancel={cancelLongPress}
        className={cn(
          "chat-list-row flex w-full min-w-0 items-center gap-3 px-3.5 py-3 text-left",
          active ? "bg-mint" : "hover:bg-inset",
        )}
      >
        {item.type === "group" ? (
          <GroupAvatar
            names={item.previewNames}
            image={
              item.avatarAttachmentId
                ? attachmentDownloadUrl(item.avatarAttachmentId)
                : null
            }
          />
        ) : (
          <Avatar
            name={title}
            image={item.type === "direct" ? item.peer.image : undefined}
            isAgent={!!agent}
            shape={agent?.avatar}
            color={agent?.color}
          />
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-[15px] text-ink",
                active || showUnread ? "font-semibold" : "font-medium",
              )}
            >
              {title}
            </span>
            {item.muted && (
              <IconBellOff
                aria-label={zhCN.conversation.mute}
                className="size-3.5 shrink-0 text-quiet"
              />
            )}
            {item.lastActivityAt && (
              <time
                dateTime={item.lastActivityAt}
                className={cn(
                  "shrink-0 text-xs",
                  unreadCount > 0
                    ? "font-medium text-brand-text"
                    : "text-subtle",
                )}
              >
                {formatActivityLabel(item.lastActivityAt)}
              </time>
            )}
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate text-xs text-subtle">
              {draft ? (
                <>
                  <span className="font-medium text-destructive">
                    {zhCN.conversation.draftsPrefix}
                  </span>
                  {draft}
                </>
              ) : item.unreadMention ? (
                <>
                  <span className="font-medium text-destructive">
                    {zhCN.conversation.unreadMentionPrefix}
                  </span>
                  {previewText}
                </>
              ) : (
                previewText ||
                zhCN.connection.memberCountLine.replace("{count}", "—")
              )}
            </span>
            {item.pinned && !showUnread && (
              <IconPin className="size-3.5 shrink-0 text-quiet" />
            )}
            {showUnread && (
              <span
                key={`${item.id}-${unreadCount}-${item.markedUnread}`}
                role="img"
                aria-label={zhCN.conversation.unread}
                className={cn(
                  "unread-pop min-w-5 shrink-0 rounded-full px-1.5 text-center text-[11px] font-semibold leading-5",
                  item.muted
                    ? "bg-quiet/30 text-subtle"
                    : "bg-unread text-unread-ink",
                )}
              >
                {item.markedUnread && unreadCount === 0
                  ? "1"
                  : unreadCount > 99
                    ? "99+"
                    : unreadCount}
              </span>
            )}
          </span>
        </span>
      </button>
    )
  }

  const menuItem = menu
    ? (conversations.find((item) => item.id === menu.item.id) ??
      archivedItems.find((item) => item.id === menu.item.id) ??
      menu.item)
    : null

  function menuAction(
    body: Parameters<typeof updateConversationPreferences>[1],
  ) {
    if (!menu) return
    prefs.mutate({ id: menu.item.id, body })
  }

  return (
    <aside
      aria-label={zhCN.conversation.listAriaLabel}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-r border-line bg-panel"
    >
      <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-line-soft liquid-chrome px-4">
        <div className="min-w-0">
          <h2 className="truncate text-base font-bold text-ink">{name}</h2>
          <p className="text-xs text-subtle">{zhCN.conversation.listTitle}</p>
        </div>
        <Dialog.Root open={creating} onOpenChange={setCreating}>
          <Dialog.Trigger asChild>
            <button
              type="button"
              aria-label={zhCN.conversation.newChat}
              title={zhCN.conversation.newChat}
              onClick={() => setError("")}
              className="grid size-9 shrink-0 place-items-center motion-press rounded-lg text-subtle hover:bg-fill-soft hover:text-ink"
            >
              <IconPlus className="size-5" />
            </button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="liquid-scrim fixed inset-0 z-40 bg-[var(--scrim)]" />
            <Dialog.Content className="liquid-dialog popover-surface fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl p-5 outline-none sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <Dialog.Title className="text-lg font-bold text-ink">
                    {zhCN.conversation.dialogTitle}
                  </Dialog.Title>
                  <Dialog.Description className="mt-1 text-xs text-subtle">
                    {zhCN.conversation.dialogDesc}
                  </Dialog.Description>
                </div>
                <Dialog.Close asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="rounded-lg"
                    aria-label={zhCN.common.close}
                  >
                    <IconX className="size-5" />
                  </Button>
                </Dialog.Close>
              </div>

              <div className="flex flex-col gap-2.5">
                <details
                  name="conversation-kind"
                  className="group rounded-xl border border-line-soft open:border-primary/30"
                >
                  <summary className="flex cursor-pointer items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold text-ink select-none">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-mint text-brand-text">
                      <IconUserPlus className="size-4" />
                    </span>
                    <span className="flex-1">
                      {zhCN.conversation.byMemberId}
                    </span>
                    <IconChevronRight className="size-4 text-quiet transition-transform group-open:rotate-90" />
                  </summary>
                  <form
                    onSubmit={submit}
                    className="flex flex-col gap-3 border-t border-line-soft p-4"
                  >
                    <AccountField
                      id="peer-actor"
                      label={zhCN.conversation.peerMemberId}
                      name="peer"
                      maxLength={36}
                      required
                      autoComplete="off"
                    />
                    <Button
                      type="submit"
                      className="self-end rounded-lg"
                      disabled={!list.isFetched || create.isPending}
                    >
                      {zhCN.conversation.startDirect}
                    </Button>
                    {error && (
                      <p role="alert" className="text-xs text-destructive">
                        {error}
                      </p>
                    )}
                  </form>
                </details>

                <CreateGroup onCreated={() => setCreating(false)} />

                <details
                  name="conversation-kind"
                  className="group rounded-xl border border-line-soft open:border-primary/30"
                >
                  <summary className="flex cursor-pointer items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold text-ink select-none">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-mint text-brand-text">
                      <IconSparkles className="size-4" />
                    </span>
                    <span className="flex-1">
                      {zhCN.conversation.agentDmEntry}
                    </span>
                    <IconChevronRight className="size-4 text-quiet transition-transform group-open:rotate-90" />
                  </summary>
                  <div className="border-t border-line-soft p-4">
                    <AgentPanel onOpen={() => setCreating(false)} />
                  </div>
                </details>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>

      <div className="flex shrink-0 flex-col gap-2 border-b border-line-soft px-3 py-2.5">
        <div className="relative">
          <label htmlFor="conversation-search" className="sr-only">
            {zhCN.conversation.searchLoadedLabel}
          </label>
          <IconSearch
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-quiet"
          />
          <input
            id="conversation-search"
            type="search"
            aria-label={zhCN.conversation.searchLoadedLabel}
            placeholder={zhCN.conversation.searchPlaceholder}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            className="h-9 w-full rounded-lg bg-inset pr-3 pl-9 text-sm text-ink outline-none placeholder:text-subtle focus:ring-2 focus:ring-primary/20"
          />
        </div>
        <fieldset className="flex min-w-0 items-center gap-1 overflow-x-auto">
          <legend className="sr-only">{zhCN.conversation.filterLabel}</legend>
          {filterOptions().map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={cn(
                "shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                filter === value
                  ? "bg-mint text-brand-text"
                  : "text-subtle hover:bg-inset hover:text-ink",
              )}
            >
              {label}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {globalSearchQuery.length >= 2 && (
          <section
            aria-label={zhCN.conversation.globalSearchTitle}
            className="border-b border-line-soft py-2"
          >
            <h3 className="px-3.5 py-1 text-xs font-semibold text-subtle">
              {zhCN.conversation.globalSearchTitle}
            </h3>
            {globalMessages.isPending && (
              <p className="px-3.5 py-1 text-xs text-subtle">
                {zhCN.common.loading}
              </p>
            )}
            {globalMessages.data?.items.length === 0 && (
              <p className="px-3.5 py-1 text-xs text-subtle">
                {zhCN.conversation.globalSearchEmpty}
              </p>
            )}
            <ul>
              {globalMessages.data?.items.slice(0, 8).map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      useChatState
                        .getState()
                        .requestJump(item.conversationId, item.seq)
                      setQuery("")
                    }}
                    className="flex w-full flex-col gap-0.5 px-3.5 py-2 text-left hover:bg-inset"
                  >
                    <span className="text-xs font-medium text-brand-text">
                      {item.conversationTitle ?? zhCN.conversation.listTitle}
                    </span>
                    <span className="line-clamp-2 text-xs text-ink">
                      {item.senderName ? `${item.senderName}：` : ""}
                      {item.text}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {list.isPending && (
          <div className="flex flex-col gap-2 p-3">
            {[0, 1, 2, 3].map((n) => (
              <div
                key={n}
                className="flex animate-pulse items-center gap-3 px-2 py-2"
              >
                <div className="size-11 rounded-full bg-fill-soft" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-2/3 rounded bg-fill-soft" />
                  <div className="h-3 w-1/2 rounded bg-fill-soft" />
                </div>
              </div>
            ))}
          </div>
        )}
        {list.isError && (
          <div className="p-4">
            <Button
              variant="outline"
              className="rounded-lg"
              onClick={() => void list.refetch()}
            >
              {zhCN.conversation.listError}
            </Button>
          </div>
        )}

        {pinnedItems.length > 0 && (
          <section aria-label={zhCN.conversation.pinnedGroup}>
            <h3 className="flex items-center gap-1.5 px-3.5 pt-2.5 pb-1 text-xs font-semibold text-subtle">
              <IconPin className="size-3" />
              {zhCN.conversation.pinnedGroup}
            </h3>
            {pinnedItems.map(renderItem)}
          </section>
        )}
        {normalItems.length > 0 && (
          <section aria-label={zhCN.conversation.all}>
            {pinnedItems.length > 0 && (
              <h3 className="flex items-center gap-1.5 px-3.5 pt-2.5 pb-1 text-xs font-semibold text-subtle">
                <IconChat className="size-3" />
                {zhCN.conversation.listTitle}
              </h3>
            )}
            {normalItems.map(renderItem)}
          </section>
        )}

        {list.isSuccess && visible.length === 0 && !showArchived && (
          <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
            <span className="grid size-10 place-items-center rounded-full bg-inset text-quiet">
              <IconChat className="size-5" />
            </span>
            <p className="text-sm text-subtle">
              {conversations.length === 0
                ? zhCN.conversation.emptyAll
                : zhCN.conversation.emptyFiltered}
            </p>
            {conversations.length === 0 && (
              <p className="text-xs text-quiet">
                {zhCN.conversation.emptyHint}
              </p>
            )}
          </div>
        )}
        {list.hasNextPage && (
          <div className="flex justify-center py-3">
            <Button
              variant="ghost"
              size="sm"
              className="rounded-lg text-brand-text"
              onClick={() => void list.fetchNextPage()}
              disabled={list.isFetchingNextPage}
            >
              {list.isFetchingNextPage
                ? zhCN.conversation.loadingMore
                : zhCN.conversation.loadMore}
            </Button>
          </div>
        )}

        <div className="border-t border-line-soft">
          <button
            type="button"
            aria-expanded={showArchived}
            onClick={() => setShowArchived((value) => !value)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-subtle hover:bg-inset"
          >
            <span className="flex items-center gap-2">
              <IconArchive className="size-3.5" />
              {showArchived
                ? zhCN.conversation.hideArchived
                : zhCN.conversation.archivedToggle}
            </span>
            <IconChevronRight
              className={cn(
                "size-3.5 transition-transform",
                showArchived && "rotate-90",
              )}
            />
          </button>
          {showArchived && archivedItems.map((item) => renderItem(item))}
        </div>
      </div>

      {statusSlot && (
        <div className="shrink-0 border-t border-line-soft px-3.5 py-2 text-xs">
          {statusSlot}
        </div>
      )}

      {menu && menuItem && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={zhCN.conversation.contextMenuLabel}
          style={{ left: menu.x, top: menu.y }}
          className="popover-surface fixed z-50 flex w-44 flex-col rounded-lg p-1 text-sm"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => menuAction({ pinned: !menuItem.pinned })}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-left text-ink hover:bg-mint"
          >
            <IconPin className="size-4 text-subtle" />
            {menuItem.pinned ? zhCN.conversation.unpin : zhCN.conversation.pin}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => menuAction({ markedUnread: !menuItem.markedUnread })}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-left text-ink hover:bg-mint"
          >
            <IconChat className="size-4 text-subtle" />
            {menuItem.markedUnread
              ? zhCN.conversation.clearUnreadMark
              : zhCN.conversation.markUnread}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => menuAction({ muted: !menuItem.muted })}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-left text-ink hover:bg-mint"
          >
            <IconBellOff className="size-4 text-subtle" />
            {menuItem.muted ? zhCN.conversation.unmute : zhCN.conversation.mute}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => menuAction({ archived: !menuItem.archived })}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-left text-ink hover:bg-mint"
          >
            <IconArchive className="size-4 text-subtle" />
            {menuItem.archived
              ? zhCN.conversation.unarchive
              : zhCN.conversation.archive}
          </button>
        </div>
      )}
    </aside>
  )
}
