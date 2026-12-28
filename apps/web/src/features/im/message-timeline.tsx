"use client"

import type { ConversationDetail, Message } from "@flockai/protocol"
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
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { Button } from "@/components/ui/button"
import { type LocalMessage, useChatState } from "./chat-state"
import { GroupMembers } from "./group-controls"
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

function sendError(problem: unknown) {
  if (problem instanceof ImRequestError) {
    if (problem.status === 401) return "登录已失效，请重新登录。"
    if (problem.status === 429) return "发送过快，请稍后重试。"
    if (problem.status === 409) return "这条消息的标识已被使用。"
    if (problem.code === "REPLY_NOT_VISIBLE")
      return "引用已不可见，请取消引用后重新发送。"
    if (problem.status === 400) return "消息不符合当前长度限制。"
  }
  return "发送失败，请重试。"
}

export function MessageTimeline({
  id,
  actorId,
}: {
  id: string
  actorId: string
}) {
  const cache = useQueryClient()
  const history = useQuery(historyOptions(id))
  const detail = useQuery({
    queryKey: detailKey(id),
    queryFn: ({ signal }) => getConversation(id, signal),
  })
  const group =
    detail.data?.conversation.type === "group" ? detail.data : undefined
  const [replyTarget, setReplyTarget] = useState<Message>()
  const [visibleTail, setVisibleTail] = useState(false)
  const [tabVisible, setTabVisible] = useState(true)
  const tail = useRef<HTMLSpanElement>(null)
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
  const scroller = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const restore = useRef<{ height: number; top: number } | null>(null)
  const mounted = useRef(true)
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

  useLayoutEffect(() => {
    if (!messages?.length && !waiting.length) return
    const element = scroller.current
    if (!element) return
    if (restore.current) {
      element.scrollTop =
        restore.current.top + element.scrollHeight - restore.current.height
      restore.current = null
    } else if (follow.current) {
      element.scrollTop = element.scrollHeight
    }
  }, [messages?.length, waiting.length])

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
      })
      if (!cache.getQueryData<History>(historyKey(id))) return
      saveLocal(id, { ...local, state: "confirmed" })
      const next = cache.setQueryData<History>(historyKey(id), (current) =>
        current ? mergeHistory(current, [message]) : undefined,
      )
      if (next) {
        acknowledge(id, next.items, actorId)
        if (BigInt(next.coveredThrough) < BigInt(message.seq)) {
          // The HTTP response may arrive before a preceding message's realtime event.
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
    if (!text || !history.isSuccess) return
    follow.current = true
    setDraft(id, "")
    setReplyTarget(undefined)
    void send({
      clientMessageId: crypto.randomUUID(),
      text,
      state: "sending",
      replyToMessageId: replyTarget?.id,
    })
  }

  return (
    <section
      aria-label={group ? "群聊消息" : "私聊消息"}
      className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card"
    >
      <h2 className="border-b border-border px-5 py-4 text-lg font-semibold">
        {group?.conversation.type === "group"
          ? group.conversation.title
          : "私聊消息"}
      </h2>
      {group && <GroupMembers detail={group} actorId={actorId} />}
      <div
        ref={scroller}
        onScroll={() => {
          const element = scroller.current
          if (element)
            follow.current =
              element.scrollHeight - element.scrollTop - element.clientHeight <
              48
        }}
        className="flex h-[clamp(12rem,calc(100dvh-28rem),32rem)] sm:h-[clamp(12rem,calc(100dvh-26rem),32rem)] flex-col gap-3 overflow-y-auto px-4 py-4 sm:px-6"
      >
        {history.isPending && (
          <p className="text-sm text-muted-foreground">正在加载消息…</p>
        )}
        {history.isError && (
          <Button variant="outline" onClick={() => void history.refetch()}>
            重新加载消息
          </Button>
        )}
        {history.data?.hasOlder && (
          <Button
            variant="outline"
            className="self-center"
            onClick={() => void loadOlder()}
            disabled={olderLoading}
          >
            加载较早消息
          </Button>
        )}
        {history.isSuccess && !messages?.length && !waiting.length && (
          <p className="text-sm text-muted-foreground">还没有消息。</p>
        )}
        <ol aria-label="消息时间轴" className="flex flex-col gap-3">
          {messages?.map((message) => (
            <MessageItem
              key={message.id}
              message={message}
              mine={message.senderActorId === actorId}
              author={
                group?.members.find(
                  (member) => member.actorId === message.senderActorId,
                )?.name
              }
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
          ))}
          {waiting.map((message) => (
            <li
              key={message.clientMessageId}
              className="flex flex-col items-end gap-1"
            >
              <p className="max-w-[90%] whitespace-pre-wrap break-words rounded-xl bg-secondary px-4 py-2">
                {message.text}
              </p>
              {message.state === "failed" ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void send(message)}
                >
                  重试发送
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {message.state === "sending" ? "发送中…" : "已发送"}
                </span>
              )}
            </li>
          ))}
        </ol>
        <span ref={tail} aria-hidden="true" className="h-px shrink-0" />
      </div>
      <form
        className="flex flex-col gap-3 border-t border-border p-4 sm:p-5"
        onSubmit={submit}
      >
        {replyTarget && (
          <div className="flex items-center justify-between gap-3 rounded-md bg-secondary p-2 text-sm">
            <span className="truncate">
              回复：{replyTarget.parts[0].text.slice(0, 120)}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReplyTarget(undefined)}
            >
              取消引用
            </Button>
          </div>
        )}
        <label htmlFor="message-text" className="text-sm font-medium">
          消息
        </label>
        <textarea
          id="message-text"
          name="message"
          rows={2}
          maxLength={4000}
          value={draft}
          onChange={(event) => setDraft(id, event.target.value)}
          className="w-full resize-y rounded-md border border-input bg-card px-3 py-2 focus-visible:outline-2 focus-visible:outline-ring"
        />
        <Button
          type="submit"
          className="self-end"
          disabled={!history.isSuccess || !draft.trim()}
        >
          发送
        </Button>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </section>
  )
}

function receiptLabel(
  message: Message,
  actorId: string,
  detail?: ConversationDetail,
) {
  if (!detail) return undefined
  const eligible = detail.members.filter(
    (member) =>
      member.actorId !== actorId &&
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
  receipt,
  onReply,
}: {
  message: Message
  mine: boolean
  author?: string
  receipt?: string
  onReply: () => void
}) {
  return (
    <li
      className={
        mine
          ? "flex flex-col items-end gap-1"
          : "flex flex-col items-start gap-1"
      }
      data-seq={message.seq}
    >
      <span className="px-1 text-xs text-muted-foreground">
        {mine ? "我" : (author ?? "对方")}
      </span>
      <div
        className={
          mine
            ? "max-w-[90%] min-w-0 rounded-xl bg-secondary px-4 py-2"
            : "max-w-[90%] min-w-0 rounded-xl border border-border bg-background px-4 py-2"
        }
      >
        {message.reply && (
          <blockquote className="mb-2 border-l-2 border-border pl-2 text-sm text-muted-foreground wrap-anywhere">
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
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        {receipt && <span>{receipt}</span>}
        <Button type="button" size="xs" variant="ghost" onClick={onReply}>
          回复
        </Button>
      </div>
    </li>
  )
}
