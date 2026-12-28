"use client"

import type {
  AgentRunSummary,
  ConversationDetail,
  Message,
} from "@flockai/protocol"
import {
  getConversation,
  ImRequestError,
  markConversationRead,
  messageHistory,
  sendMessage,
} from "@flockai/sdk"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  type FormEvent,
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import {
  IconArrowLeft,
  IconArrowUp,
  IconBot,
  IconCheck,
  IconPanelRight,
  IconPlus,
  IconReply,
  IconSmile,
  IconUsers,
  IconWand,
  IconX,
} from "@/components/icons"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { avatarBadgeClass, avatarMarks } from "./agent-panel"
import {
  AgentReplyState,
  AgentToolSummary,
  agentRunsKey,
  useAgentRuns,
} from "./agent-runs"
import { type LocalMessage, useChatState } from "./chat-state"
import { avatarStyleFor } from "./conversation-list"
import {
  groupAgentNotice,
  GroupMembers,
  useAgentDirectoryQuery,
} from "./group-controls"
import {
  catchUp,
  compareSeq,
  detailKey,
  type History,
  historyKey,
  historyOptions,
  listKey,
  mergeHistory,
} from "./history"
import { SafeMarkdown } from "./safe-markdown"

const empty: LocalMessage[] = []

const quickEmojis = [
  "😀",
  "😄",
  "😂",
  "🥹",
  "😍",
  "🤔",
  "😮",
  "😅",
  "👍",
  "👏",
  "🙏",
  "💪",
  "🎉",
  "✨",
  "🔥",
  "❤️",
  "✅",
  "🚀",
  "💡",
  "☕",
]

const markdownActions = [
  { label: "加粗", prefix: "**", suffix: "**", placeholder: "重点内容" },
  { label: "斜体", prefix: "*", suffix: "*", placeholder: "强调文字" },
  { label: "无序列表", prefix: "- ", suffix: "", placeholder: "列表项" },
  { label: "引用", prefix: "> ", suffix: "", placeholder: "引用内容" },
  { label: "代码块", prefix: "```\n", suffix: "\n```", placeholder: "代码" },
] as const

function sendError(problem: unknown) {
  if (problem instanceof ImRequestError) {
    if (problem.status === 401) return "登录已失效，请重新登录。"
    if (problem.status === 429) return "发送过快，请稍后重试。"
    if (problem.code === "AGENT_ARCHIVED")
      return "此 Agent 已归档，历史仍可查看。"
    if (problem.status === 409) return "这条消息的标识已被使用。"
    if (problem.code === "REPLY_NOT_VISIBLE")
      return "引用已不可见，请取消引用后重新发送。"
    if (problem.status === 400) return "消息不符合当前长度限制。"
  }
  return "发送失败，请重试。"
}

function dayKey(iso: string) {
  const d = new Date(iso)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

function dayLabel(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  const sameYear = d.getFullYear() === now.getFullYear()
  return new Intl.DateTimeFormat(
    "zh-CN",
    sameYear
      ? { month: "long", day: "numeric" }
      : { year: "numeric", month: "long", day: "numeric" },
  ).format(d)
}

function timeLabel(iso: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso))
}

export function MessageTimeline({
  id,
  actorId,
  headerStatus,
}: {
  id: string
  actorId: string
  headerStatus?: ReactNode
}) {
  const cache = useQueryClient()
  const history = useQuery(historyOptions(id))
  const detail = useQuery({
    queryKey: detailKey(id),
    queryFn: ({ signal }) => getConversation(id, signal),
  })
  const group =
    detail.data?.conversation.type === "group" ? detail.data : undefined
  const peer =
    detail.data?.conversation.type === "direct"
      ? detail.data.conversation.peer
      : undefined
  const agent = peer?.agent
  const runQuery = useAgentRuns(id, !!agent || !!group)
  const directory = useAgentDirectoryQuery(!!group)
  const ownedAgentIds = new Set(
    (directory.data?.items ?? []).map((item) => item.id),
  )
  const groupAgents =
    group?.members.flatMap((member) =>
      member.agent ? [{ ...member.agent, name: member.name }] : [],
    ) ?? []
  const groupAgentCount = groupAgents.length
  const runs = runQuery.data?.items ?? []
  const recoveredResults = useRef(new Set<string>())
  const superseded = new Set(
    runs.flatMap((run) => (run.previousRunId ? [run.previousRunId] : [])),
  )
  const visibleRuns = runs.filter(
    (run) => run.state !== "completed" && !superseded.has(run.id),
  )
  const [replyTarget, setReplyTarget] = useState<Message>()
  const [mentionIds, setMentionIds] = useState<string[]>([])
  const [mentionOpen, setMentionOpen] = useState(false)
  const [mentionQuery, setMentionQuery] = useState("")
  const [mentionFromTyping, setMentionFromTyping] = useState(false)
  const [visibleTail, setVisibleTail] = useState(false)
  const [tabVisible, setTabVisible] = useState(true)
  const [infoOpen, setInfoOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const tail = useRef<HTMLSpanElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const follow = useRef(true)
  const restore = useRef<{ height: number; top: number } | null>(null)
  const mounted = useRef(true)
  const sentRead = useRef("")
  const myReadSeq = detail.data?.members.find(
    (member) => member.actorId === actorId,
  )?.lastReadSeq
  const lastVisibleSeq = history.data?.items.at(-1)?.seq
  const knownThrough = history.data?.coveredThrough
  const membershipVersion = history.data?.membershipVersion
  const draft = useChatState((store) => store.drafts[id] ?? "")
  const setDraft = useChatState((store) => store.setDraft)
  const pending = useChatState((store) => store.pending[id] ?? empty)
  const saveLocal = useChatState((store) => store.saveLocal)
  const acknowledge = useChatState((store) => store.acknowledge)
  const [error, setError] = useState("")
  const [olderLoading, setOlderLoading] = useState(false)
  const messages = history.data?.items
  const confirmed = new Set(
    messages
      ?.filter((message) => message.senderActorId === actorId)
      .map((message) => message.clientMessageId),
  )
  const waiting = pending.filter(
    (message) => !confirmed.has(message.clientMessageId),
  )

  useEffect(() => {
    if (!messages || !runQuery.data) return
    const needed = runQuery.data.items.flatMap((run) =>
      run.resultMessageId &&
      !recoveredResults.current.has(run.resultMessageId) &&
      !messages.some((message) => message.id === run.resultMessageId)
        ? [run.resultMessageId]
        : [],
    )
    if (!needed.length) return
    for (const id of needed) recoveredResults.current.add(id)
    void catchUp(cache, id, AbortSignal.timeout(15_000)).catch(() => {
      for (const id of needed) recoveredResults.current.delete(id)
    })
  }, [cache, id, messages, runQuery.data])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (messages) acknowledge(id, messages, actorId)
  }, [messages, id, actorId, acknowledge])

  useEffect(() => {
    const marker = tail.current
    if (!marker) return
    const observer = new IntersectionObserver(([entry]) =>
      setVisibleTail(entry?.isIntersecting ?? false),
    )
    const visibility = () =>
      setTabVisible(document.visibilityState === "visible")
    visibility()
    observer.observe(marker)
    document.addEventListener("visibilitychange", visibility)
    return () => {
      observer.disconnect()
      document.removeEventListener("visibilitychange", visibility)
    }
  }, [])

  useEffect(() => {
    if (
      !visibleTail ||
      !tabVisible ||
      !lastVisibleSeq ||
      lastVisibleSeq !== knownThrough ||
      myReadSeq === undefined ||
      compareSeq(lastVisibleSeq, myReadSeq) <= 0
    )
      return
    const key = `${membershipVersion}:${lastVisibleSeq}`
    if (sentRead.current === key) return
    sentRead.current = key
    void markConversationRead(id, lastVisibleSeq)
      .then(() => {
        void cache.invalidateQueries({ queryKey: listKey })
        void cache.invalidateQueries({ queryKey: detailKey(id) })
      })
      .catch(() => {
        if (sentRead.current === key) sentRead.current = ""
      })
  }, [
    visibleTail,
    tabVisible,
    lastVisibleSeq,
    knownThrough,
    myReadSeq,
    membershipVersion,
    id,
    cache,
  ])

  function resizeTextarea(el: HTMLTextAreaElement | null) {
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 28), 160)}px`
  }

  const timelineSize =
    (messages?.length ?? 0) +
    waiting.length +
    visibleRuns.reduce((size, run) => size + 1 + run.output.length, 0)
  useLayoutEffect(() => {
    if (!timelineSize) return
    const element = scroller.current
    if (!element) return
    if (restore.current) {
      element.scrollTop =
        restore.current.top + element.scrollHeight - restore.current.height
      restore.current = null
    } else if (follow.current) {
      element.scrollTop = element.scrollHeight
    }
  }, [timelineSize])

  async function loadOlder() {
    const first = history.data?.items[0]
    if (!first || olderLoading) return
    setOlderLoading(true)
    setError("")
    try {
      const page = await messageHistory(id, { beforeSeq: first.seq })
      if ((page.membershipVersion ?? 1) !== history.data?.membershipVersion) {
        await history.refetch()
        return
      }
      const element = scroller.current
      if (element && page.items.length)
        restore.current = {
          height: element.scrollHeight,
          top: element.scrollTop,
        }
      cache.setQueryData<History>(historyKey(id), (current) =>
        current ? mergeHistory(current, page.items, page.hasMore) : undefined,
      )
    } catch {
      if (mounted.current) setError("无法加载较早消息，请重试。")
    } finally {
      if (mounted.current) setOlderLoading(false)
    }
  }

  async function send(local: LocalMessage) {
    saveLocal(id, { ...local, state: "sending" })
    if (mounted.current) setError("")
    try {
      const message = await sendMessage(id, {
        clientMessageId: local.clientMessageId,
        text: local.text,
        format: "markdown",
        replyToMessageId: local.replyToMessageId,
        mentionActorIds: local.mentionActorIds?.length
          ? local.mentionActorIds
          : undefined,
      })
      if (agent || group)
        void cache.invalidateQueries({ queryKey: agentRunsKey(id) })
      if (!cache.getQueryData<History>(historyKey(id))) return
      saveLocal(id, { ...local, state: "confirmed" })
      const next = cache.setQueryData<History>(historyKey(id), (current) =>
        current ? mergeHistory(current, [message]) : undefined,
      )
      if (next) {
        acknowledge(id, next.items, actorId)
        if (BigInt(next.coveredThrough) < BigInt(message.seq)) {
          await catchUp(cache, id, AbortSignal.timeout(15_000))
        }
      }
    } catch (problem) {
      const items = cache.getQueryData<History>(historyKey(id))?.items ?? []
      const accepted = items.some(
        (item) =>
          item.senderActorId === actorId &&
          item.clientMessageId === local.clientMessageId,
      )
      if (accepted) return
      saveLocal(id, { ...local, state: "failed" })
      if (mounted.current) setError(sendError(problem))
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || !history.isSuccess || agent?.enabled === false) return
    follow.current = true
    setDraft(id, "")
    setReplyTarget(undefined)
    setMentionIds([])
    setMentionOpen(false)
    void send({
      clientMessageId: crypto.randomUUID(),
      text,
      state: "sending",
      replyToMessageId: replyTarget?.id,
      mentionActorIds: mentionIds.length ? mentionIds : undefined,
    })
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape" && mentionOpen) {
      event.preventDefault()
      setMentionOpen(false)
      setMentionFromTyping(false)
      return
    }
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      event.currentTarget.form?.requestSubmit()
    }
  }

  function pickMention(targetId: string) {
    if (!group) return
    const member = group.members.find((item) => item.actorId === targetId)
    if (!member) return
    const el = composerRef.current
    const cursor = el?.selectionStart ?? draft.length
    let next: string
    if (mentionFromTyping) {
      const at = draft.lastIndexOf("@", Math.max(0, cursor - 1))
      next =
        at >= 0
          ? `${draft.slice(0, at)}@${member.name} ${draft.slice(cursor)}`
          : `${draft}@${member.name} `
    } else {
      next = `${draft.slice(0, cursor)}@${member.name} ${draft.slice(cursor)}`
    }
    setDraft(id, next.slice(0, 4000))
    setMentionIds((list) =>
      list.includes(member.actorId) ? list : [...list, member.actorId],
    )
    setMentionOpen(false)
    setMentionQuery("")
    setMentionFromTyping(false)
    requestAnimationFrame(() => {
      composerRef.current?.focus()
      composerRef.current?.setSelectionRange(next.length, next.length)
    })
  }

  const mentionCandidates = group
    ? group.members
        .filter(
          (member) =>
            member.actorId !== actorId &&
            (!mentionQuery ||
              member.name.toLowerCase().includes(mentionQuery.toLowerCase())),
        )
        .sort((a, b) => Number(!!b.agent) - Number(!!a.agent))
    : []

  function agentAvatarForRun(run: AgentRunSummary) {
    return (
      groupAgents.find((item) => item.id === run.agentId)?.avatar ??
      agent?.avatar ??
      "orbit"
    )
  }

  function runControlsEnabled(run: AgentRunSummary) {
    if (!group) return agent?.enabled ?? false
    const memberAgent = groupAgents.find((item) => item.id === run.agentId)
    return (
      !!memberAgent?.enabled &&
      (run.triggerActorId === actorId || ownedAgentIds.has(run.agentId))
    )
  }

  function renderRun(run: AgentRunSummary) {
    return (
      <AgentReplyState
        key={run.id}
        run={run}
        enabled={runControlsEnabled(run)}
        avatar={agentAvatarForRun(run)}
        triggerLabel={
          group
            ? run.triggerActorId === actorId
              ? "由你 @触发"
              : "由群成员触发"
            : undefined
        }
        canAudit={
          run.triggerActorId === actorId || ownedAgentIds.has(run.agentId)
        }
      />
    )
  }

  function insertSnippet(before: string, after: string, fallback: string) {
    const el = composerRef.current
    const start = el?.selectionStart ?? draft.length
    const end = el?.selectionEnd ?? draft.length
    const selectedText = draft.slice(start, end) || fallback
    const next =
      draft.slice(0, start) + before + selectedText + after + draft.slice(end)
    setDraft(id, next.slice(0, 4000))
    requestAnimationFrame(() => resizeTextarea(composerRef.current))
    setMenuOpen(false)
    requestAnimationFrame(() => {
      composerRef.current?.focus()
      composerRef.current?.setSelectionRange(
        start + before.length,
        start + before.length + selectedText.length,
      )
    })
  }

  const title =
    detail.data?.conversation.type === "group"
      ? detail.data.conversation.title
      : (detail.data?.conversation.peer.name ?? "消息")

  return (
    <section
      aria-label={group ? "群聊消息" : "私聊消息"}
      className="glass-pane relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-[24px]"
    >
      <header className="z-10 px-3 pt-3 pb-1 sm:px-5 sm:pt-4">
        <div className="glass-bar flex items-center gap-2 rounded-[20px] px-3 py-2.5 sm:px-4">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="md:hidden"
            aria-label="返回会话"
            onClick={() => useChatState.getState().select(null)}
          >
            <IconArrowLeft className="size-5" />
          </Button>
          <span
            aria-hidden="true"
            className={cn(
              "hidden size-10 shrink-0 place-items-center rounded-full text-base font-bold sm:grid",
              group
                ? "bg-mint-soft text-brand-text"
                : agent
                  ? avatarBadgeClass[agent.avatar]
                  : "bg-mint-soft text-brand-text",
            )}
          >
            {group ? (
              <IconUsers className="size-5" />
            ) : agent ? (
              avatarMarks[agent.avatar]
            ) : (
              (Array.from(title)[0] ?? "·")
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate text-base font-bold text-ink sm:text-lg">
                {title}
              </h2>
              {agent && (
                <span className="shrink-0 rounded-full bg-mint-soft px-2 py-0.5 text-[11px] font-semibold text-brand-text">
                  Agent
                </span>
              )}
            </div>
            <p className="truncate text-xs text-subtle">
              {group
                ? `${detail.data?.members.length ?? 0} 位成员 · 群聊`
                : agent
                  ? agent.enabled
                    ? "AI 私聊 · 必要上下文会发送给所选模型"
                    : "AI 私聊 · 此 Agent 已归档"
                  : "私聊"}
            </p>
          </div>
          <Button
            type="button"
            variant={infoOpen ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label={group ? "群信息" : "会话详情"}
            title={group ? "群信息" : "会话详情"}
            aria-expanded={infoOpen}
            onClick={() => setInfoOpen((value) => !value)}
          >
            {group ? (
              <IconUsers className="size-5" />
            ) : (
              <IconPanelRight className="size-5" />
            )}
          </Button>
        </div>
        {headerStatus && (
          <div className="mt-1.5 flex items-center justify-between gap-2 px-2 text-[11px]">
            {headerStatus}
            {agent?.enabled === false && (
              <span className="text-xs text-subtle">
                此 Agent 已归档，历史仍可查看。
              </span>
            )}
          </div>
        )}
      </header>

      {group && groupAgentCount > 0 && (
        <div className="mx-3 mb-1 rounded-2xl bg-mint/45 px-3.5 py-2 text-xs leading-relaxed text-subtle sm:mx-5">
          {groupAgentNotice}
        </div>
      )}

      {group && runQuery.isError && (
        <p role="alert" className="px-5 pt-1 text-xs text-destructive">
          无法加载运行状态。{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void runQuery.refetch()}
          >
            重新加载
          </button>
        </p>
      )}
      {agent && runQuery.isError && (
        <p role="alert" className="px-5 pt-1 text-xs text-destructive">
          无法加载运行状态。{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void runQuery.refetch()}
          >
            重新加载
          </button>
        </p>
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden bg-[var(--wallpaper)]">
        <div className="relative flex min-w-0 flex-1 flex-col">
          <div
            ref={scroller}
            onScroll={() => {
              const element = scroller.current
              if (element)
                follow.current =
                  element.scrollHeight -
                    element.scrollTop -
                    element.clientHeight <
                  64
            }}
            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-4 sm:px-8"
          >
            {history.isPending && (
              <div className="flex flex-col gap-4 py-4">
                {[0, 1, 2].map((n) => (
                  <div
                    key={n}
                    className={cn(
                      "flex animate-pulse items-end gap-3",
                      n % 2 ? "justify-end" : "justify-start",
                    )}
                  >
                    {!(n % 2) && (
                      <div className="size-9 rounded-full bg-fill-soft" />
                    )}
                    <div className="h-16 w-48 rounded-3xl bg-fill-soft" />
                  </div>
                ))}
              </div>
            )}
            {history.isError && (
              <div className="py-8 text-center">
                <Button
                  variant="outline"
                  onClick={() => void history.refetch()}
                >
                  重新加载消息
                </Button>
              </div>
            )}
            {history.data?.hasOlder && (
              <div className="mb-4 flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void loadOlder()}
                  disabled={olderLoading}
                >
                  {olderLoading ? "正在加载…" : "加载较早消息"}
                </Button>
              </div>
            )}
            {history.isSuccess && !messages?.length && !waiting.length && (
              <div className="flex flex-col items-center gap-2 py-16 text-center">
                <span className="grid size-12 place-items-center rounded-full bg-mint-soft text-brand-text">
                  <IconBot className="size-6" />
                </span>
                <p className="text-sm font-medium text-subtle">还没有消息。</p>
                <p className="text-xs text-quiet">
                  发送第一条消息，开始这段对话吧。
                </p>
              </div>
            )}
            <ol aria-label="消息时间轴" className="flex flex-col gap-3">
              {messages?.map((message, index) => {
                const completed = runs.find(
                  (run) => run.resultMessageId === message.id,
                )
                const prev = messages[index - 1]
                const showDay =
                  !prev || dayKey(prev.createdAt) !== dayKey(message.createdAt)
                const senderMember = group?.members.find(
                  (member) => member.actorId === message.senderActorId,
                )
                const senderName =
                  senderMember?.name ??
                  (agent && peer?.actorId === message.senderActorId
                    ? peer.name
                    : undefined) ??
                  "对方"
                const senderAgentAvatar =
                  senderMember?.agent?.avatar ??
                  (agent && peer?.actorId === message.senderActorId
                    ? agent.avatar
                    : undefined)
                return (
                  <Fragment key={message.id}>
                    {showDay && (
                      <li
                        aria-hidden="true"
                        className="my-2 flex justify-center select-none"
                      >
                        <span className="rounded-full bg-date-pill px-3.5 py-1 text-xs font-medium text-date-ink">
                          {dayLabel(message.createdAt)}
                        </span>
                      </li>
                    )}
                    <MessageItem
                      message={message}
                      mine={message.senderActorId === actorId}
                      author={senderName}
                      isAgent={
                        !!senderMember?.agent ||
                        (!!agent && peer?.actorId === message.senderActorId)
                      }
                      mentioned={
                        message.mentionActorIds?.includes(actorId) ?? false
                      }
                      senderAvatarKey={senderAgentAvatar}
                      receipt={
                        message.senderActorId === actorId
                          ? receiptLabel(message, actorId, detail.data)
                          : undefined
                      }
                      onReply={() => {
                        setReplyTarget(message)
                        document.getElementById("message-text")?.focus()
                      }}
                    />
                    {completed && completed.tools.length > 0 && (
                      <li className="ml-12">
                        <AgentToolSummary run={completed} />
                      </li>
                    )}
                    {visibleRuns
                      .filter((run) => run.triggerMessageId === message.id)
                      .map(renderRun)}
                  </Fragment>
                )
              })}
              {visibleRuns
                .filter(
                  (run) =>
                    !messages?.some(
                      (message) => message.id === run.triggerMessageId,
                    ),
                )
                .map(renderRun)}
              {waiting.map((message) => (
                <li
                  key={message.clientMessageId}
                  className="flex flex-col items-end gap-1"
                >
                  <p className="max-w-[min(84%,36rem)] rounded-[24px_12px_24px_24px] bg-bubble-mine px-4 py-3 text-[15px] leading-6 wrap-anywhere text-bubble-mine-ink">
                    {message.text}
                  </p>
                  {message.state === "failed" ? (
                    <Button
                      size="xs"
                      variant="outline"
                      className="text-destructive"
                      onClick={() => void send(message)}
                    >
                      重试发送
                    </Button>
                  ) : (
                    <span className="px-1 text-[11px] text-subtle">
                      {message.state === "sending" ? "发送中…" : "已发送"}
                    </span>
                  )}
                </li>
              ))}
            </ol>
            <span ref={tail} aria-hidden="true" className="block h-px" />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 bottom-0 left-0 h-5 bg-gradient-to-t from-surface/60 to-transparent"
          />
        </div>

        {infoOpen && detail.data && (
          <aside
            aria-label={group ? "群信息面板" : "会话详情面板"}
            className="glass-pane absolute top-3 right-3 bottom-3 z-20 flex w-[min(22rem,calc(100%-1.5rem))] flex-col overflow-y-auto rounded-[24px] lg:static lg:z-auto lg:my-2 lg:mr-3 lg:w-80 lg:shrink-0 lg:shadow-none"
          >
            <div className="relative m-3 overflow-hidden rounded-2xl bg-gradient-to-br from-mint-soft via-mint to-mint-strong/70 px-4 pt-5 pb-4">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-surface/80 px-2.5 py-1 text-[11px] font-semibold text-brand-text">
                  {group ? "群聊详情" : "会话详情"}
                </span>
                <button
                  type="button"
                  aria-label="关闭详情"
                  onClick={() => setInfoOpen(false)}
                  className="grid size-7 place-items-center rounded-full bg-surface/80 text-subtle transition-colors hover:text-ink"
                >
                  <IconX className="size-4" />
                </button>
              </div>
              <div className="mt-3 flex flex-col items-center text-center">
                <div
                  aria-hidden="true"
                  className={cn(
                    "grid size-16 place-items-center rounded-full text-2xl font-bold shadow-sm ring-4 ring-surface",
                    group
                      ? "bg-surface text-brand-text"
                      : agent
                        ? avatarBadgeClass[agent.avatar]
                        : "bg-surface text-ink",
                  )}
                >
                  {group ? (
                    <IconUsers className="size-8 text-brand-text" />
                  ) : agent ? (
                    avatarMarks[agent.avatar]
                  ) : (
                    (Array.from(title)[0] ?? "·")
                  )}
                </div>
                <p className="mt-2.5 break-words text-base font-bold text-ink">
                  {title}
                </p>
                <p className="text-xs text-subtle">
                  {group
                    ? `群聊 · ${group.members.length} 名成员`
                    : agent
                      ? `AI Agent · ${agent.enabled ? "可用" : "已归档"}`
                      : "好友私聊"}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 px-3 pb-4">
              {group ? (
                <GroupMembers detail={group} actorId={actorId} />
              ) : (
                <div className="flex flex-col gap-2 rounded-2xl border border-line-soft bg-surface p-4 text-sm">
                  <p className="font-semibold text-ink">{peer?.name}</p>
                  <p className="break-all text-xs text-subtle">
                    Actor ID：{peer?.actorId}
                  </p>
                  {agent && (
                    <p className="border-t border-line-soft pt-2 text-xs leading-relaxed text-subtle">
                      头像风格：
                      {avatarLabelsText[agent.avatar]}
                      。当前会话中的必要上下文会发送给所选模型。
                    </p>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      <div className="z-10 px-3 pt-2 pb-3 sm:px-5 sm:pb-4">
        <form
          className="relative rounded-[28px] border border-white/60 bg-surface/95 p-2.5 shadow-bar backdrop-blur-xl dark:border-white/10"
          onSubmit={submit}
        >
          {replyTarget && (
            <div className="mb-2 flex items-center justify-between gap-3 rounded-2xl bg-mint px-3 py-2 text-xs text-brand-text">
              <span className="truncate">
                回复：{replyTarget.parts[0].text.slice(0, 120)}
              </span>
              <button
                type="button"
                aria-label="取消引用"
                onClick={() => setReplyTarget(undefined)}
                className="grid size-6 shrink-0 place-items-center rounded-full hover:bg-mint-soft"
              >
                <IconX className="size-3.5" />
              </button>
            </div>
          )}

          {menuOpen && (
            <div className="popover-surface absolute bottom-full left-3 mb-2 w-52 rounded-2xl p-2">
              <p className="px-2.5 py-1.5 text-[11px] font-semibold text-subtle">
                插入 Markdown 格式
              </p>
              <div className="flex flex-col gap-0.5">
                {markdownActions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={() =>
                      insertSnippet(
                        action.prefix,
                        action.suffix,
                        action.placeholder,
                      )
                    }
                    className="rounded-xl px-2.5 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-mint hover:text-brand-text"
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {group && mentionIds.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-1.5 px-1">
              <span className="text-[11px] text-subtle">提及：</span>
              {mentionIds.map((mentionedId) => {
                const label =
                  group.members.find((item) => item.actorId === mentionedId)
                    ?.name ?? "成员"
                return (
                  <span
                    key={mentionedId}
                    className="inline-flex items-center gap-1 rounded-full bg-mint-soft px-2.5 py-1 text-xs font-medium text-brand-text"
                  >
                    @{label}
                    <button
                      type="button"
                      aria-label={`取消提及 ${label}`}
                      onClick={() =>
                        setMentionIds((list) =>
                          list.filter((item) => item !== mentionedId),
                        )
                      }
                      className="grid size-4 place-items-center rounded-full hover:bg-mint-strong"
                    >
                      <IconX className="size-3" />
                    </button>
                  </span>
                )
              })}
            </div>
          )}

          {group && mentionOpen && (
            <div className="popover-surface absolute bottom-full left-3 mb-2 w-72 rounded-2xl p-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2 px-1.5 text-xs">
                <span className="font-semibold text-ink">
                  提及成员（只有被 @ 的 Agent 会响应）
                </span>
                <button
                  type="button"
                  aria-label="关闭提及列表"
                  onClick={() => {
                    setMentionOpen(false)
                    setMentionFromTyping(false)
                  }}
                  className="text-subtle hover:text-ink"
                >
                  <IconX className="size-3.5" />
                </button>
              </div>
              <ul
                aria-label="提及成员列表"
                className="flex max-h-56 flex-col gap-0.5 overflow-y-auto"
              >
                {mentionCandidates.map((member) => (
                  <li key={member.actorId}>
                    <button
                      type="button"
                      aria-label={`提及 ${member.name}`}
                      onClick={() => pickMention(member.actorId)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-sm text-ink hover:bg-mint hover:text-brand-text"
                    >
                      <span className="min-w-0 truncate">{member.name}</span>
                      {member.agent ? (
                        <span className="shrink-0 rounded bg-mint-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand-text">
                          Agent
                        </span>
                      ) : (
                        <span className="shrink-0 text-[11px] text-subtle">
                          真人
                        </span>
                      )}
                    </button>
                  </li>
                ))}
                {!mentionCandidates.length && (
                  <li className="px-2.5 py-3 text-xs text-subtle">
                    没有匹配的群成员。
                  </li>
                )}
              </ul>
            </div>
          )}

          {emojiOpen && (
            <div className="popover-surface absolute right-3 bottom-full mb-2 w-64 rounded-2xl p-3">
              <p className="mb-2 text-[11px] font-semibold text-subtle">
                选择表情
              </p>
              <div className="grid grid-cols-5 gap-1">
                {quickEmojis.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    aria-label={emoji}
                    onClick={() => {
                      setDraft(id, (draft + emoji).slice(0, 4000))
                      composerRef.current?.focus()
                    }}
                    className="grid size-9 place-items-center rounded-xl text-lg transition-colors hover:bg-mint"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-end gap-1.5 sm:gap-2">
            {group && (
              <button
                type="button"
                aria-label="提及成员"
                title="提及群成员或 Agent"
                aria-expanded={mentionOpen}
                onClick={() => {
                  setMentionOpen((value) => !value)
                  setMentionQuery("")
                  setMentionFromTyping(false)
                  setMenuOpen(false)
                  setEmojiOpen(false)
                }}
                className={cn(
                  "mb-0.5 grid size-9 shrink-0 place-items-center rounded-full text-base font-bold transition-colors",
                  mentionOpen
                    ? "bg-mint-soft text-brand-text"
                    : "text-subtle hover:bg-fill-soft hover:text-ink",
                )}
              >
                @
              </button>
            )}
            <button
              type="button"
              aria-label="格式工具"
              title="插入 Markdown 格式"
              onClick={() => {
                setMenuOpen((value) => !value)
                setEmojiOpen(false)
                setMentionOpen(false)
              }}
              className={cn(
                "mb-0.5 grid size-9 shrink-0 place-items-center rounded-full transition-colors",
                menuOpen
                  ? "bg-mint-soft text-brand-text"
                  : "text-subtle hover:bg-fill-soft hover:text-ink",
              )}
            >
              {menuOpen ? (
                <IconWand className="size-[18px]" />
              ) : (
                <IconPlus className="size-5" />
              )}
            </button>
            <div className="min-w-0 flex-1 py-1">
              <label htmlFor="message-text" className="sr-only">
                消息
              </label>
              <textarea
                ref={composerRef}
                id="message-text"
                name="message"
                rows={1}
                maxLength={4000}
                disabled={agent?.enabled === false}
                value={draft}
                onKeyDown={handleComposerKeyDown}
                onChange={(event) => {
                  const value = event.target.value
                  setDraft(id, value)
                  resizeTextarea(event.currentTarget)
                  if (group) {
                    const before = value.slice(
                      0,
                      event.target.selectionStart ?? value.length,
                    )
                    const match = /(?:^|\s)@([^\s@]{0,20})$/.exec(before)
                    if (match) {
                      setMentionOpen(true)
                      setMentionQuery(match[1] ?? "")
                      setMentionFromTyping(true)
                    } else if (mentionFromTyping) {
                      setMentionOpen(false)
                      setMentionFromTyping(false)
                      setMentionQuery("")
                    }
                  }
                }}
                placeholder={
                  agent?.enabled === false
                    ? "此 Agent 已归档，无法继续发送消息"
                    : "输入消息…（Enter 发送，Shift+Enter 换行）"
                }
                className="max-h-40 min-h-7 w-full resize-none bg-transparent px-1.5 text-[15px] leading-7 text-ink outline-none placeholder:text-subtle"
              />
            </div>
            <button
              type="button"
              aria-label="表情"
              title="插入表情"
              onClick={() => {
                setEmojiOpen((value) => !value)
                setMenuOpen(false)
                setMentionOpen(false)
              }}
              className={cn(
                "mb-0.5 grid size-9 shrink-0 place-items-center rounded-full transition-colors",
                emojiOpen
                  ? "bg-mint-soft text-brand-text"
                  : "text-subtle hover:bg-fill-soft hover:text-ink",
              )}
            >
              <IconSmile className="size-5" />
            </button>
            <Button
              type="submit"
              size="icon"
              aria-label="发送"
              title="发送"
              className="mb-0.5 size-10 rounded-full bg-[linear-gradient(180deg,#0b8249_0%,#087c45_100%)] text-white shadow-[0_4px_12px_-4px_rgba(8,124,69,0.55)] hover:brightness-105 disabled:bg-fill-soft disabled:text-quiet disabled:bg-none disabled:shadow-none"
              disabled={
                !history.isSuccess || !draft.trim() || agent?.enabled === false
              }
            >
              <IconArrowUp className="size-5" />
            </Button>
          </div>
          {error && (
            <p role="alert" className="px-2 pt-1.5 text-xs text-destructive">
              {error}
            </p>
          )}
        </form>
        <div className="mt-1.5 flex items-center justify-between px-2 text-[11px] text-quiet">
          <span>
            {group
              ? "输入 @ 提及群成员，只有被 @ 的 Agent 会回复"
              : agent
                ? "支持基础 Markdown · 回复消息可添加引用"
                : "支持基础 Markdown · 消息按序号实时同步"}
          </span>
          {replyTarget && (
            <span className="flex items-center gap-1 text-brand-text">
              <IconCheck className="size-3" />
              已启用引用回复
            </span>
          )}
        </div>
      </div>
    </section>
  )
}

const avatarLabelsText = { orbit: "轨道", spark: "星火", leaf: "叶片" } as const

function receiptLabel(
  message: Message,
  actorId: string,
  detail?: ConversationDetail,
) {
  if (!detail) return undefined
  const eligible = detail.members.filter(
    (member) =>
      member.actorId !== actorId &&
      !member.agent &&
      compareSeq(message.seq, member.visibleAfterSeq) > 0,
  )
  const reads = eligible.filter(
    (member) => compareSeq(member.lastReadSeq, message.seq) >= 0,
  ).length
  return detail.conversation.type === "group"
    ? `${reads} 人已读`
    : reads > 0
      ? "已读"
      : "未读"
}

function MessageItem({
  message,
  mine,
  author,
  isAgent = false,
  mentioned = false,
  senderAvatarKey,
  receipt,
  onReply,
}: {
  message: Message
  mine: boolean
  author: string
  isAgent?: boolean
  mentioned?: boolean
  senderAvatarKey?: keyof typeof avatarMarks
  receipt?: string
  onReply: () => void
}) {
  return (
    <li
      className={cn(
        "group flex w-full gap-2.5",
        mine ? "flex-row-reverse" : "flex-row items-start",
      )}
      data-seq={message.seq}
    >
      {!mine && (
        <span
          aria-hidden="true"
          className={cn(
            "mt-5 grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold",
            senderAvatarKey
              ? avatarBadgeClass[senderAvatarKey]
              : avatarStyleFor(author),
          )}
        >
          {senderAvatarKey
            ? avatarMarks[senderAvatarKey]
            : Array.from(author)[0]}
        </span>
      )}
      <div
        className={cn(
          "flex max-w-[min(84%,36rem)] min-w-0 flex-col gap-1",
          mine ? "items-end" : "items-start",
        )}
      >
        {!mine && (
          <span className="flex items-center gap-1.5 px-1 text-xs font-medium text-subtle">
            {author}
            {isAgent && (
              <span className="rounded bg-mint-soft px-1 py-0.5 text-[10px] font-semibold text-brand-text">
                AI
              </span>
            )}
          </span>
        )}
        <div
          className={cn(
            "min-w-0 wrap-anywhere px-4 py-3 text-[15px] leading-6",
            mine
              ? "rounded-[24px_12px_24px_24px] bg-bubble-mine text-bubble-mine-ink"
              : "rounded-[12px_24px_24px_24px] border border-line-soft bg-bubble-peer text-bubble-peer-ink shadow-[0_1px_2px_rgba(40,71,53,0.05)]",
          )}
        >
          {message.reply && (
            <blockquote className="mb-2 rounded-r-xl border-l-2 border-primary/50 bg-primary/8 px-2.5 py-1.5 text-xs text-subtle">
              {message.reply.visible ? message.reply.excerpt : "引用消息不可见"}
            </blockquote>
          )}
          {message.format === "markdown" ? (
            <SafeMarkdown text={message.parts[0].text} />
          ) : (
            <p className="whitespace-pre-wrap wrap-anywhere">
              {message.parts[0].text}
            </p>
          )}
        </div>
        <div
          className={cn(
            "flex items-center gap-1.5 px-1 text-[11px] text-subtle",
            mine ? "flex-row" : "flex-row-reverse",
          )}
        >
          <span>{timeLabel(message.createdAt)}</span>
          {mentioned && <span className="text-brand-text">提到了你</span>}
          {receipt && <span className="text-brand-text">{receipt}</span>}
          <button
            type="button"
            aria-label="回复"
            title="回复这条消息"
            onClick={onReply}
            className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] text-subtle transition-colors hover:bg-mint-soft hover:text-brand-text"
          >
            <IconReply className="size-3" />
            <span className="sr-only">回复</span>
          </button>
        </div>
      </div>
    </li>
  )
}
