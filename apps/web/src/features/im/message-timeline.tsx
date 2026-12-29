"use client"

import {
  type AgentRunSummary,
  type AttachmentInfo,
  defaultAttachmentMaxBytes,
  type Message,
  maxAttachmentCountPerMessage,
} from "@flockai/protocol"
import {
  attachmentDownloadUrl,
  enableAgent,
  forwardMessages,
  getConversation,
  ImRequestError,
  listConversations,
  markConversationRead,
  messageHistory,
  recallMessage,
  resolveUploadMimeType,
  searchConversationMessages,
  sendMessage,
  setMessageReaction,
  uploadAttachment,
} from "@flockai/sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Dialog } from "radix-ui"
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
import { Avatar, GroupAvatar } from "@/components/avatar"
import {
  IconArrowDown,
  IconArrowLeft,
  IconBot,
  IconForward,
  IconPaperclip,
  IconSearch,
  IconSendNote,
  IconShield,
  IconSmile,
  IconTrash,
  IconType,
  IconUsers,
  IconX,
} from "@/components/icons"
import { Button } from "@/components/ui/button"
import { fill, zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"
import { isAgentModelUsable } from "./agent-model-label"
import { AgentProfileDrawer } from "./agent-profile-drawer"
import { AgentProposalCard } from "./agent-proposal-card"
import {
  AgentReplyState,
  AgentToolSummary,
  agentRunsKey,
  useAgentRuns,
} from "./agent-runs"
import { formatFileSize } from "./attachment-gallery"
import { BotChangeCards } from "./bot-change-cards"
import { type LocalMessage, useChatState } from "./chat-state"
import {
  emojiCategories,
  filterEmojis,
  pushRecentEmoji,
  readRecentEmojis,
  writeRecentEmojis,
} from "./emoji-data"
import { useAgentDirectoryQuery } from "./group-controls"
import { GroupDetailPanel } from "./group-detail-panel"
import {
  applyReactionEvent,
  catchUp,
  compareSeq,
  detailKey,
  type History,
  historyKey,
  historyOptions,
  listKey,
  mergeHistory,
} from "./history"
import { ImageLightbox, type LightboxImage } from "./image-lightbox"
import { MessageItem } from "./message-item"
import {
  dayKey,
  dayLabel,
  firstUnreadSeqAtEntry,
  mergeTimelineEntries,
  pruneMentionsFromText,
  removeMentionFromText,
} from "./message-utils"
import { NoModelNoticeCard } from "./no-model-notice"

const empty: LocalMessage[] = []

type PendingAttachment = {
  localId: string
  file: File
  state: "uploading" | "ready" | "error"
  info?: AttachmentInfo
  previewUrl?: string
}

function getMarkdownActions() {
  return [
    {
      key: "bold",
      label: zhCN.message.formatBold,
      prefix: "**",
      suffix: "**",
      placeholder: zhCN.message.formatBoldSample,
    },
    {
      key: "italic",
      label: zhCN.message.formatItalic,
      prefix: "*",
      suffix: "*",
      placeholder: zhCN.message.formatItalicSample,
    },
    {
      key: "list",
      label: zhCN.message.formatList,
      prefix: "- ",
      suffix: "",
      placeholder: zhCN.message.formatListSample,
    },
    {
      key: "quote",
      label: zhCN.message.formatQuote,
      prefix: "> ",
      suffix: "",
      placeholder: zhCN.message.formatQuoteSample,
    },
    {
      key: "code",
      label: zhCN.message.formatCode,
      prefix: "```\n",
      suffix: "\n```",
      placeholder: zhCN.message.formatCodeSample,
    },
  ] as const
}

function sendError(problem: unknown): string {
  if (problem instanceof ImRequestError) {
    if (problem.status === 401) return zhCN.message.errorLoginExpired
    if (problem.status === 429) return zhCN.message.errorRateLimited
    if (problem.code === "AGENT_ARCHIVED")
      return zhCN.message.errorAgentArchived
    if (problem.status === 409) return zhCN.message.errorConflict
    if (problem.code === "REPLY_NOT_VISIBLE")
      return zhCN.message.errorReplyHidden
    if (problem.code === "ATTACHMENT_NOT_USABLE")
      return zhCN.message.errorAttachmentUnusable
    if (problem.code === "ATTACHMENT_STORAGE_UNAVAILABLE")
      return zhCN.message.errorStorageUnavailable
    if (problem.code === "MESSAGE_RECALL_FORBIDDEN")
      return zhCN.message.errorRecallForbidden
    if (problem.code === "MESSAGE_RECALL_EXPIRED")
      return zhCN.message.errorRecallExpired
    if (problem.status === 413) return zhCN.message.errorPayloadTooLarge
    if (problem.status === 400) return zhCN.message.errorInvalidMessage
  }
  return zhCN.message.errorSendGeneric
}

function attachmentProblem(problem: unknown): string {
  if (problem instanceof ImRequestError) {
    if (problem.status === 413) return zhCN.message.errorPayloadTooLarge
    if (problem.code === "ATTACHMENT_TYPE_MISMATCH")
      return zhCN.message.errorTypeMismatch
    if (problem.code === "ATTACHMENT_SIZE_MISMATCH")
      return zhCN.message.errorSizeMismatch
    if (problem.code === "ATTACHMENT_NOT_UPLOADED")
      return zhCN.message.errorNotUploaded
    if (problem.code === "ATTACHMENT_STORAGE_UNAVAILABLE")
      return zhCN.message.errorStorageUnavailable
  }
  return zhCN.message.errorUploadGeneric
}

function attachmentIsLikelyImage(file: File) {
  return (
    file.type.startsWith("image/") || /\.(png|jpe?g|gif|webp)$/i.test(file.name)
  )
}

export function MessageTimeline({
  id,
  actorId,
  headerStatus,
  connectionState = "online",
  sendTyping,
}: {
  id: string
  actorId: string
  headerStatus?: ReactNode
  connectionState?: "connecting" | "online" | "reconnecting" | "expired"
  sendTyping?: (conversationId: string, isTyping: boolean) => void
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
  const enablePrimary = useMutation({
    mutationFn: (agentId: string) => enableAgent(agentId),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: detailKey(id) }),
        cache.invalidateQueries({ queryKey: listKey }),
        cache.invalidateQueries({ queryKey: ["agent-directory"] }),
      ])
    },
  })
  const runQuery = useAgentRuns(id, !!agent || !!group)
  const directory = useAgentDirectoryQuery(!!group || !!agent)
  const ownedAgentIds = new Set(
    (directory.data?.items ?? []).map((item) => item.id),
  )
  const peerAgentRecord = agent
    ? (directory.data?.items ?? []).find((item) => item.id === agent.id)
    : undefined
  // A bot whose model no longer resolves cannot run: the worker refuses the
  // placeholder selection, so the composer must not pretend it can send.
  const agentHasNoModel =
    !!peerAgentRecord &&
    !isAgentModelUsable(
      peerAgentRecord.model,
      directory.data?.models ?? [],
      directory.data?.connections ?? [],
    )
  const groupAgents =
    group?.members.flatMap((member) =>
      member.agent ? [{ ...member.agent, name: member.name }] : [],
    ) ?? []
  const runs = runQuery.data?.items ?? []
  const recoveredResults = useRef(new Set<string>())
  const superseded = new Set(
    runs.flatMap((run) => (run.previousRunId ? [run.previousRunId] : [])),
  )

  const [replyTarget, setReplyTarget] = useState<Message>()
  const [mentionIds, setMentionIds] = useState<string[]>([])
  const [mentionOpen, setMentionOpen] = useState(false)
  const [mentionQuery, setMentionQuery] = useState("")
  const [mentionFromTyping, setMentionFromTyping] = useState(false)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [visibleTail, setVisibleTail] = useState(true)
  const [awayNewCount, setAwayNewCount] = useState(0)
  const [tabVisible, setTabVisible] = useState(true)
  const [infoOpen, setInfoOpen] = useState(false)
  const [noticeExpanded, setNoticeExpanded] = useState(false)
  const [formatOpen, setFormatOpen] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [emojiCategory, setEmojiCategory] = useState("smileys")
  const [emojiQuery, setEmojiQuery] = useState("")
  const [pendingFiles, setPendingFiles] = useState<PendingAttachment[]>([])
  const [dragActive, setDragActive] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [forwardIds, setForwardIds] = useState<string[] | null>(null)
  const [lightboxId, setLightboxId] = useState<string | null>(null)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [recentEmojis, setRecentEmojis] = useState<string[]>([])
  const [olderLoading, setOlderLoading] = useState(false)
  const [forwarding, setForwarding] = useState(false)

  const tail = useRef<HTMLSpanElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const searchButtonRef = useRef<HTMLButtonElement>(null)
  const searchBarRef = useRef<HTMLDivElement>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  )
  const [initialReadBoundary, setInitialReadBoundary] = useState<string | null>(
    null,
  )
  const previewUrls = useRef(new Set<string>())
  const follow = useRef(true)
  const justJumped = useRef(false)
  const restore = useRef<{ height: number; top: number } | null>(null)
  const mounted = useRef(true)
  const sentRead = useRef("")
  const lastKnownSeq = useRef<string | undefined>(undefined)
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  )

  const draft = useChatState((store) => store.drafts[id] ?? "")
  const setDraft = useChatState((store) => store.setDraft)
  const pending = useChatState((store) => store.pending[id] ?? empty)
  const saveLocal = useChatState((store) => store.saveLocal)
  const acknowledge = useChatState((store) => store.acknowledge)
  const jumpRequest = useChatState((store) => store.jumpRequest)
  const runMode = useChatState((store) => store.agentModes[id] ?? "smart")
  const setRunMode = useChatState((store) => store.setAgentMode)
  const typingEnabled = useChatState((store) => store.typingEnabled)
  const typingMap = useChatState((store) => store.typingByConversation[id])
  const lastTypingSentRef = useRef(0)
  const typingActiveRef = useRef(false)
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  )
  const sendTypingRef = useRef(sendTyping)
  sendTypingRef.current = sendTyping

  const messages = history.data?.items
  const lastVisibleSeq = messages?.at(-1)?.seq
  const knownThrough = history.data?.coveredThrough
  const myReadSeq = detail.data?.members.find(
    (member) => member.actorId === actorId,
  )?.lastReadSeq
  const membershipVersion = history.data?.membershipVersion
  const myRole = group?.members.find(
    (member) => member.actorId === actorId,
  )?.role

  const confirmed = new Set(
    messages
      ?.filter((message) => message.senderActorId === actorId)
      .map((message) => message.clientMessageId),
  )
  const waiting = pending.filter(
    (message) => !confirmed.has(message.clientMessageId),
  )

  // Agent replies are persisted with clientMessageId = run.id; reconcile the
  // streaming card against the stored message so both never render at once.
  const visibleRuns = runs.filter(
    (run) =>
      run.state !== "completed" &&
      !superseded.has(run.id) &&
      !(messages ?? []).some(
        (message) =>
          message.clientMessageId === run.id &&
          message.senderActorId === run.replyActorId,
      ),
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
    for (const item of needed) recoveredResults.current.add(item)
    void catchUp(cache, id, AbortSignal.timeout(15_000)).catch(() => {
      for (const item of needed) recoveredResults.current.delete(item)
    })
  }, [cache, id, messages, runQuery.data])

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus()
  }, [searchOpen])

  useEffect(() => {
    mounted.current = true
    const urls = previewUrls.current
    return () => {
      mounted.current = false
      for (const url of urls) URL.revokeObjectURL(url)
      urls.clear()
      if (highlightTimer.current) clearTimeout(highlightTimer.current)
      if (toastTimer.current) clearTimeout(toastTimer.current)
    }
  }, [])

  useEffect(() => {
    setRecentEmojis(readRecentEmojis())
  }, [])

  useEffect(() => {
    if (initialReadBoundary !== null || myReadSeq === undefined) return
    setInitialReadBoundary(myReadSeq)
  }, [initialReadBoundary, myReadSeq])

  const unreadCutoffSeq =
    initialReadBoundary !== null
      ? firstUnreadSeqAtEntry(messages ?? [], actorId, initialReadBoundary)
      : null

  useEffect(() => {
    if (!searchOpen) return
    const onDown = (event: globalThis.MouseEvent) => {
      if (
        event.target instanceof Node &&
        searchBarRef.current?.contains(event.target)
      )
        return
      setSearchOpen(false)
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setSearchOpen(false)
        searchButtonRef.current?.focus()
      }
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [searchOpen])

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
    if (visibleTail) {
      setAwayNewCount(0)
      lastKnownSeq.current = lastVisibleSeq
      return
    }
    if (
      lastVisibleSeq &&
      lastKnownSeq.current &&
      compareSeq(lastVisibleSeq, lastKnownSeq.current) > 0
    ) {
      const added = Number(
        BigInt(lastVisibleSeq) - BigInt(lastKnownSeq.current),
      )
      setAwayNewCount((count) => Math.min(999, count + added))
    }
    if (lastVisibleSeq) lastKnownSeq.current = lastVisibleSeq
  }, [lastVisibleSeq, visibleTail])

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
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 24), 150)}px`
  }

  const timelineSize =
    (messages?.length ?? 0) +
    (history.data?.notices?.length ?? 0) +
    waiting.length +
    visibleRuns.reduce((size, run) => size + 1 + run.output.length, 0)
  useLayoutEffect(() => {
    if (!timelineSize || justJumped.current) return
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

  function flashHighlight(messageId: string) {
    setHighlightId(messageId)
    if (highlightTimer.current) clearTimeout(highlightTimer.current)
    highlightTimer.current = setTimeout(() => {
      if (mounted.current) setHighlightId(null)
    }, 2200)
  }

  function scrollToElement(messageId: string) {
    requestAnimationFrame(() => {
      const root = scroller.current
      const target = root?.querySelector(
        `[data-message-id="${CSS.escape(messageId)}"]`,
      )
      target?.scrollIntoView({ block: "center", behavior: "smooth" })
      flashHighlight(messageId)
    })
  }

  async function jumpToSeq(targetSeq: string) {
    setError("")
    const existing = cache
      .getQueryData<History>(historyKey(id))
      ?.items.find((item) => item.seq === targetSeq)
    follow.current = false
    if (existing) {
      scrollToElement(existing.id)
      return
    }
    justJumped.current = true
    try {
      const page = await messageHistory(id, {
        aroundSeq: targetSeq,
        limit: 40,
      })
      const firstItem = page.items[0]
      const boundary = BigInt(page.visibleAfterSeq ?? "0")
      const next: History = {
        items: page.items,
        hasOlder: firstItem ? BigInt(firstItem.seq) > boundary + 1n : false,
        coveredThrough: page.items.at(-1)?.seq ?? targetSeq,
        notices: page.notices ?? [],
        membershipVersion:
          page.membershipVersion ?? history.data?.membershipVersion ?? 1,
      }
      cache.setQueryData<History>(historyKey(id), next)
      const found = page.items.find((item) => item.seq === targetSeq)
      setTimeout(() => {
        if (!mounted.current) return
        if (found) scrollToElement(found.id)
        justJumped.current = false
      }, 60)
      setTimeout(() => {
        if (!mounted.current) return
        void catchUp(cache, id, AbortSignal.timeout(15_000)).catch(() => {})
      }, 400)
    } catch (problem) {
      justJumped.current = false
      setError(sendError(problem))
    }
  }

  const jumpNonce = useRef(0)
  useEffect(() => {
    if (
      jumpRequest &&
      jumpRequest.conversationId === id &&
      jumpRequest.nonce !== jumpNonce.current
    ) {
      jumpNonce.current = jumpRequest.nonce
      const seq = jumpRequest.seq
      useChatState.getState().clearJumpRequest()
      void jumpToSeq(seq)
    }
  })

  async function jumpToQuote(messageId: string) {
    setError("")
    follow.current = false
    let current = cache.getQueryData<History>(historyKey(id)) ?? history.data
    const foundNow = current?.items.find((m) => m.id === messageId)
    if (foundNow) {
      scrollToElement(foundNow.id)
      return
    }
    let pages = 0
    while (current?.hasOlder && pages < 30) {
      const first = current.items[0]
      if (!first) break
      pages++
      try {
        const page = await messageHistory(id, { beforeSeq: first.seq })
        current = mergeHistory(current, page.items, page.hasMore, page.notices)
        cache.setQueryData<History>(historyKey(id), current)
        const found = current.items.find((m) => m.id === messageId)
        if (found) {
          justJumped.current = true
          setTimeout(() => {
            if (!mounted.current) return
            scrollToElement(found.id)
            justJumped.current = false
          }, 50)
          return
        }
      } catch (problem) {
        setError(sendError(problem))
        return
      }
    }
    showNotice(zhCN.message.quoteHidden)
  }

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
        current
          ? mergeHistory(current, page.items, page.hasMore, page.notices)
          : undefined,
      )
    } catch {
      if (mounted.current) setError(zhCN.message.olderFailed)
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
        ...(agent
          ? {
              runMode: useChatState.getState().agentModes[id] ?? "smart",
            }
          : {}),
        replyToMessageId: local.replyToMessageId,
        mentionActorIds: local.mentionActorIds?.length
          ? local.mentionActorIds
          : undefined,
        attachmentIds: local.attachmentIds?.length
          ? local.attachmentIds
          : undefined,
      })
      if (agent || group)
        void cache.invalidateQueries({ queryKey: agentRunsKey(id) })
      void cache.invalidateQueries({ queryKey: listKey })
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

  function clearTypingStopTimer() {
    if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current)
    typingStopTimerRef.current = undefined
  }

  function stopTypingIndicator() {
    clearTypingStopTimer()
    lastTypingSentRef.current = 0
    if (typingActiveRef.current) {
      typingActiveRef.current = false
      sendTypingRef.current?.(id, false)
    }
  }

  useEffect(() => {
    return () => {
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current)
      if (typingActiveRef.current) {
        typingActiveRef.current = false
        sendTypingRef.current?.(id, false)
      }
    }
  }, [id])

  function pulseTyping(value: string) {
    if (!value.trim()) {
      stopTypingIndicator()
      return
    }
    const send = sendTypingRef.current
    if (!send || !typingEnabled || agent?.enabled === false) return
    const now = Date.now()
    if (!typingActiveRef.current || now - lastTypingSentRef.current >= 2_000) {
      send(id, true)
      lastTypingSentRef.current = now
      typingActiveRef.current = true
    }
    clearTypingStopTimer()
    typingStopTimerRef.current = setTimeout(() => {
      typingStopTimerRef.current = undefined
      lastTypingSentRef.current = 0
      if (typingActiveRef.current) {
        typingActiveRef.current = false
        sendTypingRef.current?.(id, false)
      }
    }, 2_500)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = draft.trim()
    if (
      (!text && !pendingFiles.length) ||
      pendingFiles.some((item) => item.state !== "ready") ||
      !history.isSuccess ||
      agent?.enabled === false ||
      agentHasNoModel
    )
      return
    follow.current = true
    const attachments = pendingFiles.flatMap((item) =>
      item.info ? [item.info] : [],
    )
    for (const item of pendingFiles) {
      if (!item.previewUrl) continue
      URL.revokeObjectURL(item.previewUrl)
      previewUrls.current.delete(item.previewUrl)
    }
    setPendingFiles([])
    setDraft(id, "")
    stopTypingIndicator()
    setReplyTarget(undefined)
    setMentionIds([])
    setMentionOpen(false)
    void send({
      clientMessageId: crypto.randomUUID(),
      text,
      state: "sending",
      replyToMessageId: replyTarget?.id,
      mentionActorIds: mentionIds.length ? mentionIds : undefined,
      attachmentIds: attachments.length
        ? attachments.map((item) => item.id)
        : undefined,
      ...(attachments.length ? { attachments } : {}),
    })
  }

  async function runAttachmentUpload(item: PendingAttachment) {
    try {
      const info = await uploadAttachment(item.file)
      if (mounted.current)
        setPendingFiles((list) =>
          list.map((entry) =>
            entry.localId === item.localId
              ? { ...entry, state: "ready", info }
              : entry,
          ),
        )
    } catch (problem) {
      if (!mounted.current) return
      setPendingFiles((list) =>
        list.map((entry) =>
          entry.localId === item.localId ? { ...entry, state: "error" } : entry,
        ),
      )
      setError(attachmentProblem(problem))
    }
  }

  function pickFiles(fileList: FileList | File[] | null) {
    if (!fileList?.length || agent?.enabled === false) return
    setError("")
    const incoming = Array.from(fileList)
    if (pendingFiles.length + incoming.length > maxAttachmentCountPerMessage) {
      setError(
        fill(zhCN.message.errorTooManyAttachments, {
          max: maxAttachmentCountPerMessage,
        }),
      )
      return
    }
    for (const file of incoming) {
      if (!resolveUploadMimeType(file.name, file.type) || file.size <= 0) {
        setError(zhCN.message.errorInvalidAttachmentType)
        return
      }
      if (file.size > defaultAttachmentMaxBytes) {
        setError(zhCN.message.errorFileTooBig)
        return
      }
    }
    const items = incoming.map((file) => {
      const previewUrl = attachmentIsLikelyImage(file)
        ? URL.createObjectURL(file)
        : undefined
      if (previewUrl) previewUrls.current.add(previewUrl)
      return {
        localId: crypto.randomUUID(),
        file,
        state: "uploading" as const,
        ...(previewUrl ? { previewUrl } : {}),
      }
    })
    setPendingFiles((current) => [...current, ...items])
    for (const item of items) void runAttachmentUpload(item)
  }

  function removePending(localId: string) {
    const target = pendingFiles.find((item) => item.localId === localId)
    const remaining = pendingFiles.filter((item) => item.localId !== localId)
    if (target?.previewUrl) {
      URL.revokeObjectURL(target.previewUrl)
      previewUrls.current.delete(target.previewUrl)
    }
    setPendingFiles(remaining)
    if (!remaining.some((item) => item.state === "error")) setError("")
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
      resizeTextarea(composerRef.current)
    })
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      if (mentionOpen) {
        event.preventDefault()
        setMentionOpen(false)
        setMentionFromTyping(false)
      }
      if (formatOpen) setFormatOpen(false)
      if (emojiOpen) setEmojiOpen(false)
      return
    }
    if (mentionOpen && mentionCandidates.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault()
        const delta = event.key === "ArrowDown" ? 1 : -1
        setMentionIndex(
          (index) =>
            (index + delta + mentionCandidates.length) %
            mentionCandidates.length,
        )
        return
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault()
        const target =
          mentionCandidates[
            Math.min(mentionIndex, mentionCandidates.length - 1)
          ]
        if (target) pickMention(target.actorId)
        return
      }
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

  function insertSnippet(before: string, after: string, fallback: string) {
    const el = composerRef.current
    const start = el?.selectionStart ?? draft.length
    const end = el?.selectionEnd ?? draft.length
    const selectedText = draft.slice(start, end) || fallback
    const next =
      draft.slice(0, start) + before + selectedText + after + draft.slice(end)
    setDraft(id, next.slice(0, 4000))
    setFormatOpen(false)
    requestAnimationFrame(() => {
      composerRef.current?.focus()
      composerRef.current?.setSelectionRange(
        start + before.length,
        start + before.length + selectedText.length,
      )
      resizeTextarea(composerRef.current)
    })
  }

  function showNotice(text: string) {
    setNotice(text)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => {
      if (mounted.current) setNotice("")
    }, 3000)
  }

  function rememberEmoji(emoji: string) {
    setRecentEmojis((prev) => {
      const next = pushRecentEmoji(prev, emoji)
      writeRecentEmojis(next)
      return next
    })
  }

  function insertEmoji(emoji: string) {
    rememberEmoji(emoji)
    const el = composerRef.current
    const start = el?.selectionStart ?? draft.length
    const end = el?.selectionEnd ?? draft.length
    const next = (draft.slice(0, start) + emoji + draft.slice(end)).slice(
      0,
      4000,
    )
    setDraft(id, next)
    requestAnimationFrame(() => {
      composerRef.current?.focus()
      const pos = start + emoji.length
      composerRef.current?.setSelectionRange(pos, pos)
      resizeTextarea(composerRef.current)
    })
  }

  async function reactTo(messageId: string, emoji: string, active: boolean) {
    setError("")
    cache.setQueryData<History>(historyKey(id), (current) =>
      current
        ? {
            ...current,
            items: current.items.map((item) =>
              item.id === messageId
                ? toggleReactionLocal(item, emoji, active)
                : item,
            ),
          }
        : current,
    )
    try {
      const result = await setMessageReaction(id, messageId, emoji, active)
      cache.setQueryData<History>(historyKey(id), (current) =>
        current ? applyReactionEvent(current, result) : current,
      )
    } catch (problem) {
      setError(sendError(problem))
    }
  }

  async function recallOne(message: Message) {
    setError("")
    try {
      const updated = await recallMessage(id, message.id)
      cache.setQueryData<History>(historyKey(id), (current) =>
        current ? mergeHistory(current, [updated]) : current,
      )
      void cache.invalidateQueries({ queryKey: listKey })
      showNotice(zhCN.message.recallDone)
    } catch (problem) {
      setError(sendError(problem))
    }
  }

  async function recallSelected() {
    const targets = (messages ?? []).filter((m) => selectedIds.includes(m.id))
    let okCount = 0
    let lastProblem: unknown
    for (const item of targets) {
      try {
        const updated = await recallMessage(id, item.id)
        cache.setQueryData<History>(historyKey(id), (current) =>
          current ? mergeHistory(current, [updated]) : current,
        )
        okCount++
      } catch (problem) {
        lastProblem = problem
      }
    }
    setSelectMode(false)
    setSelectedIds([])
    void cache.invalidateQueries({ queryKey: listKey })
    if (lastProblem && okCount === 0) setError(sendError(lastProblem))
  }

  async function doForward(targetId: string, ids: string[]) {
    setForwarding(true)
    setError("")
    try {
      const result = await forwardMessages(targetId, ids)
      setForwardIds(null)
      setSelectMode(false)
      setSelectedIds([])
      void cache.invalidateQueries({ queryKey: listKey })
      if (result.failed.length > 0) showNotice(zhCN.message.forwardPartial)
      else
        showNotice(
          fill(zhCN.message.forwardDone, { count: result.items.length }),
        )
    } catch (problem) {
      setError(sendError(problem))
    } finally {
      setForwarding(false)
    }
  }

  const title =
    detail.data?.conversation.type === "group"
      ? detail.data.conversation.title
      : (detail.data?.conversation.peer.name ?? "消息")
  const titleText = title ?? "会话"

  const timelineEntries = mergeTimelineEntries(
    messages ?? [],
    history.data?.notices ?? [],
  )
  const lightboxImages: LightboxImage[] = (messages ?? []).flatMap((message) =>
    (message.attachments ?? [])
      .filter((item) => item.kind === "image")
      .map((item) => ({ id: item.id, fileName: item.fileName })),
  )

  const forwardTargets = useQuery({
    queryKey: [...listKey, "forward-targets"] as const,
    enabled: forwardIds !== null,
    queryFn: ({ signal }) => listConversations(undefined, signal),
  })
  const searchResults = useQuery({
    queryKey: ["im", "conversation-search", id, searchQuery.trim()],
    enabled: searchOpen && searchQuery.trim().length >= 2,
    queryFn: ({ signal }) =>
      searchConversationMessages(id, searchQuery.trim(), undefined, signal),
  })

  function renderRun(run: AgentRunSummary) {
    return (
      <Fragment key={run.id}>
        <AgentReplyState
          run={run}
          enabled={
            group
              ? (() => {
                  const memberAgent = groupAgents.find(
                    (item) => item.id === run.agentId,
                  )
                  return (
                    !!memberAgent?.enabled &&
                    (run.triggerActorId === actorId ||
                      ownedAgentIds.has(run.agentId))
                  )
                })()
              : (agent?.enabled ?? false)
          }
          avatar={
            groupAgents.find((item) => item.id === run.agentId)?.avatar ??
            agent?.avatar ??
            "orbit"
          }
          color={
            groupAgents.find((item) => item.id === run.agentId)?.color ??
            agent?.color
          }
          image={
            group?.members.find((member) => member.actorId === run.replyActorId)
              ?.image ?? peer?.image
          }
          triggerLabel={
            group
              ? run.triggerActorId === actorId
                ? zhCN.runs.triggeredByYou
                : zhCN.runs.triggeredByOther
              : undefined
          }
          canAudit={
            run.triggerActorId === actorId || ownedAgentIds.has(run.agentId)
          }
        />
        {run.proposals?.length ? (
          <li className="ml-0 flex flex-col gap-2 sm:ml-12">
            {run.proposals.map((proposal) => (
              <AgentProposalCard key={proposal.id} proposal={proposal} />
            ))}
          </li>
        ) : null}
      </Fragment>
    )
  }

  function previousMessageBefore(index: number) {
    for (let j = index - 1; j >= 0; j--) {
      const entry = timelineEntries[j]
      if (entry?.kind === "message") return entry.message
    }
    return undefined
  }

  function receiptFor(message: Message) {
    if (message.senderActorId !== actorId || !detail.data) return undefined
    const eligible = detail.data.members.filter(
      (member) =>
        member.actorId !== actorId &&
        !member.agent &&
        compareSeq(message.seq, member.visibleAfterSeq) > 0,
    )
    const reads = eligible.filter(
      (member) => compareSeq(member.lastReadSeq, message.seq) >= 0,
    ).length
    if (group) return { count: reads, showReadTick: false }
    if (peer?.agent) return undefined
    return { count: reads, showReadTick: true }
  }

  const otherTypingEntries = Object.entries(typingMap ?? {}).filter(
    ([memberActorId]) => memberActorId !== actorId,
  )
  const firstTypingName = otherTypingEntries[0]?.[1]?.name
  const typingText =
    !typingEnabled || !firstTypingName
      ? ""
      : otherTypingEntries.length === 1
        ? group
          ? fill(zhCN.typing.groupOne, { name: firstTypingName })
          : zhCN.typing.directOne
        : fill(zhCN.typing.groupMany, {
            name: firstTypingName,
            count: otherTypingEntries.length,
          })

  return (
    <section
      aria-label={group ? "群聊消息" : "私聊消息"}
      className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-surface"
    >
      <header className="liquid-chrome z-10 shrink-0 border-b border-line">
        <div className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="rounded-lg md:hidden"
            aria-label={zhCN.conversation.backToList}
            onClick={() => useChatState.getState().select(null)}
          >
            <IconArrowLeft className="size-5" />
          </Button>
          <div className="hidden shrink-0 sm:block">
            {group ? (
              <GroupAvatar
                names={group.members.map((member) => member.name)}
                image={
                  group.conversation.type === "group" &&
                  group.conversation.avatarAttachmentId
                    ? attachmentDownloadUrl(
                        group.conversation.avatarAttachmentId,
                      )
                    : null
                }
                size="sm"
                className="size-10"
              />
            ) : (
              <Avatar
                name={titleText}
                image={peer?.image}
                shape={agent?.avatar}
                color={agent?.color}
                isAgent={!!agent}
                size="sm"
                className="size-10"
              />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate text-base font-bold text-ink">
                {titleText}
              </h2>
              {agent && (
                <span className="shrink-0 rounded bg-mint px-1.5 py-0.5 text-[11px] font-semibold text-brand-text">
                  {zhCN.message.agentTag}
                </span>
              )}
              {agent?.isPrimary && (
                <span className="shrink-0 rounded bg-mint px-1.5 py-0.5 text-[11px] font-semibold text-brand-text">
                  {zhCN.primaryBot.badge}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setInfoOpen((value) => !value)}
              className="block max-w-full truncate text-left text-xs text-subtle hover:text-ink"
            >
              {group
                ? `${fill(zhCN.connection.memberCountLine, { count: group.members.length })} · ${zhCN.conversation.group}`
                : agent
                  ? agent.enabled
                    ? zhCN.message.privateDirectLabel
                    : zhCN.message.archivedDirectLabel
                  : zhCN.message.privateHumanLabel}
            </button>
          </div>
          {headerStatus && connectionState === "online" && (
            <div className="shrink-0 text-[11px]">{headerStatus}</div>
          )}
          <button
            ref={searchButtonRef}
            type="button"
            aria-label={zhCN.connection.searchInConversation}
            title={zhCN.connection.searchInConversation}
            aria-pressed={searchOpen}
            onClick={() => {
              setSearchOpen((value) => !value)
              setSearchQuery("")
            }}
            className={cn(
              "motion-press grid size-9 shrink-0 place-items-center rounded-lg transition-colors",
              searchOpen
                ? "bg-mint text-brand-text"
                : "text-subtle hover:bg-inset hover:text-ink",
            )}
          >
            <IconSearch className="size-5" />
          </button>
          <button
            type="button"
            aria-label={
              group
                ? zhCN.connection.groupInfo
                : zhCN.connection.conversationInfo
            }
            title={
              group
                ? zhCN.connection.groupInfo
                : zhCN.connection.conversationInfo
            }
            aria-expanded={infoOpen}
            onClick={() => setInfoOpen((value) => !value)}
            className={cn(
              "motion-press grid size-9 shrink-0 place-items-center rounded-lg transition-colors",
              infoOpen
                ? "bg-mint text-brand-text"
                : "text-subtle hover:bg-inset hover:text-ink",
            )}
          >
            {group ? <IconUsers className="size-5" /> : <IconPanelIcon />}
          </button>
        </div>
      </header>

      {notice && (
        <div
          role="status"
          className="popover-surface absolute top-16 right-4 z-40 flex max-w-sm items-center gap-2 rounded-lg px-3.5 py-2.5 text-xs font-medium text-ink"
        >
          <span className="min-w-0 flex-1">{notice}</span>
          <button
            type="button"
            aria-label={zhCN.common.close}
            onClick={() => setNotice("")}
            className="grid size-5 shrink-0 place-items-center rounded text-subtle hover:bg-mint hover:text-ink"
          >
            <IconX className="size-3.5" />
          </button>
        </div>
      )}

      {(connectionState !== "online" || agent?.enabled === false) && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-mint px-4 py-1.5 text-xs text-ink"
        >
          {connectionState !== "online" && headerStatus}
          {agent?.enabled === false && (
            <span className="text-subtle">
              {zhCN.connection.archivedNotice}
            </span>
          )}
        </div>
      )}

      {searchOpen && (
        <div
          ref={searchBarRef}
          className="relative z-20 shrink-0 border-b border-line-soft bg-panel px-3 py-2 sm:px-4"
        >
          <div className="flex items-center gap-2">
            <input
              ref={searchInputRef}
              type="search"
              aria-label={zhCN.connection.searchInConversation}
              placeholder={zhCN.connection.searchPlaceholder}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-inset px-3 text-sm text-ink outline-none focus:border-primary"
            />
            <button
              type="button"
              aria-label={zhCN.common.close}
              onClick={() => setSearchOpen(false)}
              className="grid size-8 place-items-center rounded-lg text-subtle hover:bg-inset"
            >
              <IconX className="size-4" />
            </button>
          </div>
          {searchQuery.trim().length >= 2 && (
            <div
              role="listbox"
              aria-label={zhCN.connection.searchResultsLabel}
              className="popover-surface absolute top-full right-3 left-3 mt-1 max-h-64 overflow-y-auto rounded-lg p-1"
            >
              {searchResults.isPending && (
                <p className="p-2 text-xs text-subtle">{zhCN.common.loading}</p>
              )}
              {searchResults.data?.items.length === 0 && (
                <p className="p-2 text-xs text-subtle">
                  {zhCN.connection.searchEmpty}
                </p>
              )}
              {searchResults.data?.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    void jumpToSeq(item.seq)
                    setSearchOpen(false)
                  }}
                  className="flex w-full flex-col gap-0.5 rounded-md px-3 py-2 text-left hover:bg-mint"
                >
                  <span className="text-xs font-medium text-brand-text">
                    {item.senderName ?? ""}
                  </span>
                  <span className="line-clamp-2 text-xs text-ink">
                    <HighlightedText
                      text={item.text}
                      query={searchQuery.trim()}
                    />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {group && groupAgents.length > 0 && (
        <div className="shrink-0 border-b border-line-soft bg-mint/45 px-3.5 py-1.5 text-xs text-subtle">
          <div className="flex items-center gap-2">
            <IconShield className="size-3.5 shrink-0 text-brand-text" />
            <p className="min-w-0 flex-1 leading-relaxed">
              {noticeExpanded
                ? zhCN.conversation.agentNoticeDetail
                : zhCN.conversation.agentNoticeShort}
            </p>
            <button
              type="button"
              aria-expanded={noticeExpanded}
              onClick={() => setNoticeExpanded((value) => !value)}
              className="shrink-0 font-medium text-brand-text hover:underline"
            >
              {noticeExpanded ? zhCN.common.collapse : zhCN.common.expand}
            </button>
          </div>
        </div>
      )}

      {(group || agent) && runQuery.isError && (
        <p role="alert" className="px-4 pt-1 text-xs text-destructive">
          {zhCN.runs.loadFailed}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void runQuery.refetch()}
          >
            {zhCN.runs.reload}
          </button>
        </p>
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden chat-weave">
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
            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 py-4 sm:px-6"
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
                    <div className="h-14 w-48 rounded-xl bg-fill-soft" />
                  </div>
                ))}
              </div>
            )}
            {history.isError && (
              <div className="py-8 text-center">
                <Button
                  variant="outline"
                  className="rounded-lg"
                  onClick={() => void history.refetch()}
                >
                  {zhCN.message.historyLoadFailed}
                </Button>
              </div>
            )}
            {history.data?.hasOlder && (
              <div className="mb-4 flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-lg"
                  onClick={() => void loadOlder()}
                  disabled={olderLoading}
                >
                  {olderLoading
                    ? zhCN.message.olderLoading
                    : zhCN.message.loadOlder}
                </Button>
              </div>
            )}
            {history.isSuccess &&
              !messages?.length &&
              !waiting.length &&
              !visibleRuns.length && (
                <div className="flex flex-col items-center gap-2 py-16 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-mint text-brand-text">
                    <IconBot className="size-6" />
                  </span>
                  <p className="text-sm font-medium text-subtle">
                    {zhCN.message.emptyTimelineTitle}
                  </p>
                  <p className="text-xs text-quiet">
                    {zhCN.message.emptyTimelineHint}
                  </p>
                </div>
              )}
            <ol
              aria-label={zhCN.message.timelineLabel}
              className="flex flex-col gap-2.5"
            >
              {timelineEntries.map((entry, index) => {
                if (entry.kind === "notice") {
                  return (
                    <li
                      key={entry.key}
                      className="my-1 flex justify-center px-4"
                    >
                      <span className="rounded-full bg-date-pill px-3 py-1 text-center text-xs text-date-ink shadow-sm">
                        {entry.notice.text}
                      </span>
                    </li>
                  )
                }
                const { message } = entry
                const prevMessage = previousMessageBefore(index)
                const showDay =
                  !prevMessage ||
                  dayKey(prevMessage.createdAt) !== dayKey(message.createdAt)
                const completed = runs.find(
                  (run) => run.resultMessageId === message.id,
                )
                const senderMember = group?.members.find(
                  (member) => member.actorId === message.senderActorId,
                )
                const senderName =
                  senderMember?.name ??
                  (agent && peer?.actorId === message.senderActorId
                    ? peer.name
                    : undefined) ??
                  "对方"
                const senderIsAgent =
                  !!senderMember?.agent ||
                  (!!agent && peer?.actorId === message.senderActorId)
                const receipt = receiptFor(message)
                const canRecallMessage =
                  message.status === "completed" &&
                  (message.senderActorId === actorId ||
                    myRole === "owner" ||
                    myRole === "admin")
                return (
                  <Fragment key={entry.key}>
                    {showDay && (
                      <li
                        aria-hidden="true"
                        className="my-2 flex justify-center select-none"
                      >
                        <span className="rounded-full bg-date-pill px-3 py-1 text-xs font-medium text-date-ink">
                          {dayLabel(message.createdAt)}
                        </span>
                      </li>
                    )}
                    {message.seq === unreadCutoffSeq && (
                      <li
                        aria-label={zhCN.message.unreadDivider}
                        className="my-1 flex items-center gap-3 px-2 select-none"
                      >
                        <span className="h-px flex-1 bg-primary/30" />
                        <span className="text-xs font-medium text-brand-text">
                          {zhCN.message.unreadDivider}
                        </span>
                        <span className="h-px flex-1 bg-primary/30" />
                      </li>
                    )}
                    <MessageItem
                      message={message}
                      mine={message.senderActorId === actorId}
                      author={senderName}
                      authorImage={
                        senderMember?.image ??
                        (senderIsAgent ? peer?.image : undefined)
                      }
                      agent={
                        senderMember?.agent ??
                        (senderIsAgent ? agent : undefined)
                      }
                      inGroup={!!group}
                      isAgent={senderIsAgent}
                      mentioned={
                        message.mentionActorIds?.includes(actorId) ?? false
                      }
                      receiptCount={receipt?.count}
                      showReadTick={receipt?.showReadTick ?? false}
                      selectMode={selectMode}
                      selectedForMulti={selectedIds.includes(message.id)}
                      canRecall={canRecallMessage}
                      onToggleSelect={(mid) => {
                        setSelectedIds((list) =>
                          list.includes(mid)
                            ? list.filter((x) => x !== mid)
                            : [...list, mid],
                        )
                      }}
                      onStartSelect={(mid) => {
                        setSelectMode(true)
                        setSelectedIds((list) =>
                          list.includes(mid) ? list : [...list, mid],
                        )
                      }}
                      onReply={(target) => {
                        setReplyTarget(target)
                        document.getElementById("message-text")?.focus()
                      }}
                      onReact={(mid, emoji, active) => {
                        rememberEmoji(emoji)
                        void reactTo(mid, emoji, active)
                      }}
                      onRecall={(target) => void recallOne(target)}
                      onForward={(ids) => setForwardIds(ids)}
                      onJumpToQuote={(mid) => void jumpToQuote(mid)}
                      onOpenImage={(aid) => setLightboxId(aid)}
                      highlight={highlightId === message.id}
                    />
                    {completed && completed.tools.length > 0 && (
                      <li className="ml-0 sm:ml-12">
                        <AgentToolSummary run={completed} />
                      </li>
                    )}
                    {completed &&
                      !group &&
                      ownedAgentIds.has(completed.agentId) &&
                      completed.tools.some(
                        (tool) => tool.name === "propose_bot_change",
                      ) && (
                        <li className="ml-0 sm:ml-12">
                          <BotChangeCards
                            agentId={completed.agentId}
                            runId={completed.id}
                          />
                        </li>
                      )}
                    {completed?.proposals?.length ? (
                      <li className="ml-0 flex flex-col gap-2 sm:ml-12">
                        {completed.proposals.map((proposal) => (
                          <AgentProposalCard
                            key={proposal.id}
                            proposal={proposal}
                          />
                        ))}
                      </li>
                    ) : null}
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
              {waiting.map((local) => (
                <li
                  key={local.clientMessageId}
                  className="flex flex-col items-end gap-1"
                >
                  <div className="chat-bubble bubble-enter max-w-[min(82%,34rem)] rounded-xl rounded-tr-[4px] bg-bubble-mine px-3 py-2 text-[15px] leading-6 wrap-anywhere text-bubble-mine-ink">
                    {local.attachments?.length ? (
                      <div className="mb-1 flex flex-col gap-1 text-xs">
                        {local.attachments.map((item) => (
                          <span
                            key={item.id}
                            className="block rounded-md bg-black/8 px-2 py-1 dark:bg-white/10"
                          >
                            {item.kind === "image"
                              ? zhCN.message.imageTag
                              : zhCN.message.fileTag}
                            ：{item.fileName}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {local.text}
                  </div>
                  {local.state === "failed" ? (
                    <Button
                      size="xs"
                      variant="outline"
                      className="rounded-md text-destructive"
                      onClick={() => void send(local)}
                    >
                      {zhCN.message.retrySend}
                    </Button>
                  ) : (
                    <span className="px-1 text-[11px] text-subtle">
                      {local.state === "sending"
                        ? zhCN.message.sending
                        : zhCN.message.sent}
                    </span>
                  )}
                </li>
              ))}
              {agentHasNoModel ? (
                <li className="ml-0 flex flex-col gap-2 sm:ml-12">
                  <NoModelNoticeCard
                    variant={agent?.isPrimary ? "primary" : "agent"}
                  />
                </li>
              ) : null}
            </ol>
            {agent?.enabled &&
            agent.quickPrompts?.length &&
            !history.data?.hasOlder &&
            !(messages ?? []).some(
              (message) => message.senderActorId === actorId,
            ) &&
            waiting.length === 0 ? (
              <fieldset className="mt-3 border-0 p-0 sm:pl-12">
                <legend className="sr-only">
                  {zhCN.templates.quickPromptsLabel}
                </legend>
                <div className="flex flex-wrap gap-2">
                  {agent.quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => {
                        follow.current = true
                        void send({
                          clientMessageId: crypto.randomUUID(),
                          text: prompt,
                          state: "sending",
                        })
                      }}
                      className="rounded-full border border-primary/25 bg-surface px-3 py-1.5 text-left text-xs text-brand-text transition-colors hover:bg-mint"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : null}
            <span ref={tail} aria-hidden="true" className="block h-px" />
          </div>

          {!visibleTail && (
            <button
              type="button"
              onClick={() => {
                follow.current = true
                setAwayNewCount(0)
                const element = scroller.current
                if (element) element.scrollTop = element.scrollHeight
              }}
              className="popover-surface motion-press absolute right-4 bottom-3 z-10 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-brand-text"
            >
              <IconArrowDown className="size-3.5" />
              {awayNewCount > 0
                ? fill(zhCN.message.backToBottomNew, {
                    count: awayNewCount,
                  })
                : zhCN.message.backToBottom}
            </button>
          )}

          {dragActive && (
            <div className="pointer-events-none absolute inset-3 z-20 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-mint/90 text-sm font-semibold text-brand-text">
              {zhCN.message.dropOverlay}
            </div>
          )}
        </div>

        {infoOpen && detail.data && (
          <aside
            aria-label={
              group
                ? zhCN.connection.groupInfoPanelLabel
                : zhCN.connection.infoPanelLabel
            }
            className="motion-drawer liquid-chrome absolute inset-y-0 right-0 z-20 flex w-[min(20rem,88%)] flex-col overflow-y-auto border-l border-line shadow-xl lg:static lg:z-auto lg:w-80 lg:shrink-0 lg:shadow-none"
          >
            <div className="relative flex flex-col items-center gap-2 border-b border-line-soft p-4 text-center">
              <button
                type="button"
                aria-label={zhCN.connection.closeInfo}
                onClick={() => setInfoOpen(false)}
                className="absolute top-3 right-3 grid size-7 place-items-center rounded-lg text-subtle hover:bg-inset"
              >
                <IconX className="size-4" />
              </button>
              {group ? (
                <GroupAvatar
                  names={group.members.map((member) => member.name)}
                  image={
                    group.conversation.type === "group" &&
                    group.conversation.avatarAttachmentId
                      ? attachmentDownloadUrl(
                          group.conversation.avatarAttachmentId,
                        )
                      : null
                  }
                  size="lg"
                />
              ) : (
                <Avatar
                  name={titleText}
                  image={peer?.image}
                  shape={agent?.avatar}
                  color={agent?.color}
                  isAgent={!!agent}
                  size="lg"
                  badge={!!agent}
                />
              )}
              <p className="mt-1 max-w-full break-words text-base font-bold text-ink">
                {titleText}
              </p>
              {group ? (
                <p className="text-xs text-subtle">
                  {groupAgents.length > 0
                    ? fill(zhCN.connection.memberAgentCountLine, {
                        count: group.members.length,
                        agents: groupAgents.length,
                      })
                    : fill(zhCN.connection.memberCountLine, {
                        count: group.members.length,
                      })}
                </p>
              ) : (
                <p className="text-xs text-subtle">
                  {agent ? zhCN.agents.pageTitle : zhCN.conversation.direct}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-3 p-3">
              {group ? (
                <GroupDetailPanel
                  key={group.conversation.id}
                  detail={group}
                  actorId={actorId}
                />
              ) : agent && detail.data ? (
                <AgentProfileDrawer
                  agentId={agent.id}
                  conversation={detail.data.conversation}
                />
              ) : (
                <div className="flex flex-col gap-2 rounded-lg border border-line-soft p-3.5 text-sm">
                  <p className="font-medium text-ink">{peer?.name}</p>
                  <div>
                    <p className="text-xs text-subtle">
                      {zhCN.settings.memberIdLabel}
                    </p>
                    <p className="break-all font-mono text-xs text-subtle">
                      {peer?.actorId}
                    </p>
                  </div>
                  {agent && (
                    <p className="border-t border-line-soft pt-2 text-xs leading-relaxed text-subtle">
                      {agent.enabled
                        ? zhCN.message.privateDirectLabel
                        : zhCN.message.archivedDirectLabel}
                    </p>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {selectMode && (
        <div className="z-10 flex flex-wrap items-center justify-between gap-2 border-t border-line bg-panel px-3 py-2 sm:px-4">
          <span className="text-xs font-medium text-ink">
            {fill(zhCN.message.multiSelected, { count: selectedIds.length })}
          </span>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              className="rounded-lg"
              disabled={!selectedIds.length}
              onClick={() => setForwardIds(selectedIds)}
            >
              <IconForward className="size-3.5" />
              {zhCN.message.multiForward}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-lg text-destructive"
              disabled={!selectedIds.length}
              onClick={() => void recallSelected()}
            >
              <IconTrash className="size-3.5" />
              {zhCN.message.multiRecall}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="rounded-lg"
              onClick={() => {
                setSelectMode(false)
                setSelectedIds([])
              }}
            >
              {zhCN.message.multiCancel}
            </Button>
          </div>
        </div>
      )}

      <div className="liquid-chrome z-10 shrink-0 border-t border-line px-3 pt-2.5 pb-2.5 sm:px-4">
        {agentHasNoModel && (
          <div
            role="status"
            className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-mint px-3 py-2 text-xs text-ink"
          >
            <span>{zhCN.noModel.inputDisabled}</span>
            <Button
              asChild
              type="button"
              size="sm"
              className="motion-press rounded-lg"
            >
              <a href="/settings?tab=models">{zhCN.noModel.openSettings}</a>
            </Button>
          </div>
        )}
        {agent && !agent.enabled && agent.isPrimary && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-mint px-3 py-2 text-xs text-ink">
            <span>{zhCN.message.inputDisabledArchived}</span>
            <Button
              type="button"
              size="sm"
              className="motion-press rounded-lg"
              disabled={enablePrimary.isPending}
              onClick={() => enablePrimary.mutate(agent.id)}
            >
              {zhCN.primaryBot.reEnable}
            </Button>
          </div>
        )}
        {typingText && (
          <p className="chat-bubble typing-banner mb-1.5 ml-1 flex w-fit items-center rounded-full bg-bubble-peer px-3 py-1.5 text-xs text-subtle">
            <span className="typing-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            {typingText}
          </p>
        )}
        <form
          className="relative"
          onSubmit={submit}
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes("Files")) {
              event.preventDefault()
              setDragActive(true)
            }
          }}
          onDragLeave={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              setDragActive(false)
          }}
          onDrop={(event) => {
            event.preventDefault()
            setDragActive(false)
            pickFiles(event.dataTransfer.files)
          }}
        >
          {replyTarget && (
            <div className="bubble-enter mb-2 flex items-center justify-between gap-3 rounded-lg border-l-2 border-primary bg-mint px-3 py-1.5 text-xs text-brand-text shadow-sm">
              <span className="truncate">
                {zhCN.message.composerReplyPrefix}
                {replyTarget.parts[0].text
                  ? replyTarget.parts[0].text.slice(0, 120)
                  : zhCN.message.quoteAttachment}
              </span>
              <button
                type="button"
                aria-label={zhCN.message.cancelReply}
                onClick={() => setReplyTarget(undefined)}
                className="grid size-6 shrink-0 place-items-center rounded-md hover:bg-mint-soft"
              >
                <IconX className="size-3.5" />
              </button>
            </div>
          )}

          {formatOpen && (
            <div className="popover-surface absolute bottom-full left-10 mb-2 z-30 w-44 rounded-lg p-1.5">
              <p className="px-2 py-1 text-xs font-semibold text-subtle">
                {zhCN.message.textFormat}
              </p>
              {getMarkdownActions().map((action) => (
                <button
                  key={action.key}
                  type="button"
                  onClick={() =>
                    insertSnippet(
                      action.prefix,
                      action.suffix,
                      action.placeholder,
                    )
                  }
                  className="w-full rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-ink hover:bg-mint hover:text-brand-text"
                >
                  {action.label}
                </button>
              ))}
            </div>
          )}

          {pendingFiles.length > 0 && (
            <fieldset
              aria-label={zhCN.message.pendingAttachmentsLabel}
              className="mb-2 flex min-w-0 flex-wrap gap-2 border-0 p-0"
            >
              {pendingFiles.map((item) => (
                <div
                  key={item.localId}
                  className="relative flex w-40 flex-col overflow-hidden rounded-lg border border-line-soft bg-inset text-xs"
                >
                  {item.previewUrl ? (
                    <>
                      {/* biome-ignore lint/performance/noImgElement: Local blob preview is not served over HTTP. */}
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="h-20 w-full bg-fill-soft object-cover"
                      />
                    </>
                  ) : (
                    <div className="grid h-12 place-items-center bg-mint text-xs font-semibold text-brand-text">
                      {formatFileSize(item.file.size)}
                    </div>
                  )}
                  <div className="flex flex-col gap-0.5 px-2 py-1.5">
                    <span
                      className="truncate font-medium text-ink"
                      title={item.file.name}
                    >
                      {item.file.name}
                    </span>
                    <span
                      className={cn(
                        item.state === "error"
                          ? "text-destructive"
                          : "text-subtle",
                      )}
                    >
                      {item.state === "uploading"
                        ? zhCN.message.uploadInProgress
                        : item.state === "ready"
                          ? zhCN.message.uploadReady
                          : zhCN.message.uploadFailed}
                    </span>
                    {item.state === "error" && (
                      <button
                        type="button"
                        aria-label={fill(zhCN.message.retryUploadLabel, {
                          name: item.file.name,
                        })}
                        onClick={() => {
                          setError("")
                          setPendingFiles((current) =>
                            current.map((entry) =>
                              entry.localId === item.localId
                                ? { ...entry, state: "uploading" }
                                : entry,
                            ),
                          )
                          void runAttachmentUpload({
                            ...item,
                            state: "uploading",
                          })
                        }}
                        className="self-start font-medium text-brand-text hover:underline"
                      >
                        {zhCN.message.retryUploadShort}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={fill(zhCN.message.removeAttachmentLabel, {
                      name: item.file.name,
                    })}
                    onClick={() => removePending(item.localId)}
                    className="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-surface/90 text-subtle shadow-sm hover:text-ink"
                  >
                    <IconX className="size-3.5" />
                  </button>
                </div>
              ))}
            </fieldset>
          )}

          {group && mentionIds.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-1.5 px-1">
              <span className="text-xs text-subtle">
                {zhCN.message.mentionsPrefix}：
              </span>
              {mentionIds.map((mentionedId) => {
                const label =
                  group.members.find((item) => item.actorId === mentionedId)
                    ?.name ?? ""
                if (!label) return null
                return (
                  <span
                    key={mentionedId}
                    className="inline-flex items-center gap-1 rounded-full bg-mint px-2.5 py-1 text-xs font-medium text-brand-text"
                  >
                    @{label}
                    <button
                      type="button"
                      aria-label={fill(zhCN.message.removeMentionLabel, {
                        name: label,
                      })}
                      onClick={() => {
                        setMentionIds((list) =>
                          list.filter((item) => item !== mentionedId),
                        )
                        setDraft(id, removeMentionFromText(draft, label))
                      }}
                      className="grid size-4 place-items-center rounded-full hover:bg-mint-soft"
                    >
                      <IconX className="size-3" />
                    </button>
                  </span>
                )
              })}
            </div>
          )}

          {group && mentionOpen && (
            <div className="popover-surface absolute bottom-full left-2 mb-2 z-30 w-72 rounded-lg p-2">
              <div className="mb-1 flex items-center justify-between px-2 py-1 text-xs">
                <span className="font-semibold text-ink">
                  {zhCN.message.mentionMembers}
                </span>
                <button
                  type="button"
                  aria-label={zhCN.message.closeMention}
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
                aria-label={zhCN.message.mentionHint}
                className="max-h-56 overflow-y-auto"
              >
                {mentionCandidates.map((member, index) => (
                  <li key={member.actorId}>
                    <button
                      type="button"
                      aria-label={fill(zhCN.message.mentionItemLabel, {
                        name: member.name,
                      })}
                      onMouseEnter={() => setMentionIndex(index)}
                      onClick={() => pickMention(member.actorId)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm",
                        index === mentionIndex
                          ? "bg-mint text-brand-text"
                          : "text-ink hover:bg-inset",
                      )}
                    >
                      <span className="min-w-0 truncate">{member.name}</span>
                      {member.agent && (
                        <span className="shrink-0 rounded bg-mint-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand-text">
                          {zhCN.conversation.agentBadge}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
                {!mentionCandidates.length && (
                  <li className="px-2 py-3 text-xs text-subtle">
                    {zhCN.message.mentionEmpty}
                  </li>
                )}
              </ul>
            </div>
          )}

          {emojiOpen && (
            <div className="popover-surface absolute right-0 bottom-full mb-2 z-30 w-72 rounded-lg p-2.5">
              <input
                type="search"
                aria-label={zhCN.message.emojiSearchPlaceholder}
                placeholder={zhCN.message.emojiSearchPlaceholder}
                value={emojiQuery}
                onChange={(event) => setEmojiQuery(event.target.value)}
                className="mb-2 h-8 w-full rounded-md border border-input bg-inset px-2.5 text-xs text-ink outline-none focus:border-primary"
              />
              {!emojiQuery.trim() && recentEmojis.length > 0 && (
                <div className="mb-2">
                  <p className="mb-1 px-1 text-[11px] font-medium text-subtle">
                    {zhCN.message.emojiRecent}
                  </p>
                  <div className="grid grid-cols-6 gap-1">
                    {recentEmojis.map((char) => (
                      <button
                        key={char}
                        type="button"
                        aria-label={char}
                        onClick={() => insertEmoji(char)}
                        className="emoji-item grid size-8 place-items-center rounded-md text-base hover:bg-mint"
                      >
                        {char}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {!emojiQuery.trim() && (
                <div className="mb-2 flex gap-1">
                  {emojiCategories.map((category) => (
                    <button
                      key={category.id}
                      type="button"
                      aria-pressed={emojiCategory === category.id}
                      onClick={() => setEmojiCategory(category.id)}
                      className={cn(
                        "flex-1 rounded-md px-2 py-1 text-xs font-medium",
                        emojiCategory === category.id
                          ? "bg-mint text-brand-text"
                          : "text-subtle hover:bg-inset",
                      )}
                    >
                      {category.label}
                    </button>
                  ))}
                </div>
              )}
              <div className="grid max-h-48 grid-cols-6 gap-1 overflow-y-auto">
                {filterEmojis(emojiQuery, emojiCategory).map((item) => (
                  <button
                    key={item.char}
                    type="button"
                    aria-label={item.char}
                    title={item.keywords}
                    onClick={() => insertEmoji(item.char)}
                    className="emoji-item grid size-9 place-items-center rounded-md text-lg hover:bg-mint"
                  >
                    {item.char}
                  </button>
                ))}
              </div>
            </div>
          )}

          {agent && (
            <fieldset className="mb-1.5 border-0 p-0">
              <legend className="sr-only">{zhCN.agentMode.label}</legend>
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <span className="text-xs text-subtle">
                  {runMode === "quick"
                    ? zhCN.agentMode.quickHint
                    : zhCN.agentMode.smartHint}
                </span>
                <div className="flex items-center gap-1 rounded-full bg-inset p-0.5">
                  {(["quick", "smart"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={runMode === mode}
                      disabled={agent.enabled === false}
                      onClick={() => setRunMode(id, mode)}
                      className={cn(
                        "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                        runMode === mode
                          ? "bg-primary text-primary-foreground"
                          : "text-subtle hover:text-ink",
                      )}
                    >
                      {mode === "quick"
                        ? zhCN.agentMode.quick
                        : zhCN.agentMode.smart}
                    </button>
                  ))}
                </div>
              </div>
            </fieldset>
          )}

          <div
            className={cn(
              "liquid-field flex items-end gap-1 rounded-2xl border bg-surface px-2 py-1.5 shadow-sm",
              dragActive ? "border-primary" : "border-line",
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              tabIndex={-1}
              aria-hidden="true"
              className="hidden"
              accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,.txt,.md"
              onChange={(event) => {
                pickFiles(event.target.files)
                event.target.value = ""
              }}
            />
            <button
              type="button"
              aria-label={zhCN.message.attachLabel}
              title={zhCN.message.attachTitle}
              disabled={
                agent?.enabled === false ||
                pendingFiles.length >= maxAttachmentCountPerMessage
              }
              onClick={() => {
                setFormatOpen(false)
                setEmojiOpen(false)
                setMentionOpen(false)
                fileInputRef.current?.click()
              }}
              className="motion-press mb-0.5 grid size-8 shrink-0 place-items-center rounded-lg text-subtle transition-colors hover:bg-inset hover:text-ink disabled:opacity-50"
            >
              <IconPaperclip className="size-[18px]" />
            </button>
            {group && (
              <button
                type="button"
                aria-label={zhCN.message.mentionButtonLabel}
                title={zhCN.message.mentionButtonTitle}
                aria-expanded={mentionOpen}
                onClick={() => {
                  setMentionOpen((value) => !value)
                  setMentionQuery("")
                  setMentionFromTyping(false)
                  setMentionIndex(0)
                  setFormatOpen(false)
                  setEmojiOpen(false)
                }}
                className={cn(
                  "mb-0.5 grid size-8 shrink-0 place-items-center rounded-lg text-sm font-bold transition-colors",
                  mentionOpen
                    ? "bg-mint text-brand-text"
                    : "text-subtle hover:bg-inset hover:text-ink",
                )}
              >
                @
              </button>
            )}
            <button
              type="button"
              aria-label={zhCN.message.textFormat}
              title={zhCN.message.textFormat}
              aria-expanded={formatOpen}
              onClick={() => {
                setFormatOpen((value) => !value)
                setEmojiOpen(false)
                setMentionOpen(false)
              }}
              className={cn(
                "mb-0.5 grid size-8 shrink-0 place-items-center rounded-lg transition-colors",
                formatOpen
                  ? "bg-mint text-brand-text"
                  : "text-subtle hover:bg-inset hover:text-ink",
              )}
            >
              <IconType className="size-[18px]" />
            </button>
            <div className="min-w-0 flex-1 py-0.5">
              <label htmlFor="message-text" className="sr-only">
                {zhCN.message.inputLabel}
              </label>
              <textarea
                ref={composerRef}
                id="message-text"
                name="message"
                rows={1}
                maxLength={4000}
                disabled={agent?.enabled === false || agentHasNoModel}
                value={draft}
                onKeyDown={handleComposerKeyDown}
                onPaste={(event) => {
                  if (event.clipboardData.files.length > 0) {
                    event.preventDefault()
                    pickFiles(event.clipboardData.files)
                  }
                }}
                onChange={(event) => {
                  const value = event.target.value
                  pulseTyping(value)
                  setDraft(id, value)
                  resizeTextarea(event.currentTarget)
                  if (mentionIds.length && group) {
                    const pruned = pruneMentionsFromText(
                      value,
                      mentionIds,
                      group.members,
                    )
                    if (pruned.length !== mentionIds.length)
                      setMentionIds(pruned)
                  }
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
                      setMentionIndex(0)
                    } else if (mentionFromTyping) {
                      setMentionOpen(false)
                      setMentionFromTyping(false)
                      setMentionQuery("")
                    }
                  }
                }}
                placeholder={
                  agent?.enabled === false
                    ? zhCN.message.inputDisabledArchived
                    : agentHasNoModel
                      ? zhCN.noModel.inputDisabled
                      : zhCN.message.composerPlaceholder
                }
                className="max-h-40 min-h-7 w-full resize-none bg-transparent px-1.5 text-[15px] leading-7 text-ink outline-none placeholder:text-subtle"
              />
            </div>
            <button
              type="button"
              aria-label={zhCN.message.emojiTitle}
              title={zhCN.message.emojiTitle}
              aria-expanded={emojiOpen}
              onClick={() => {
                setEmojiOpen((value) => !value)
                setEmojiQuery("")
                setFormatOpen(false)
                setMentionOpen(false)
              }}
              className={cn(
                "mb-0.5 grid size-8 shrink-0 place-items-center rounded-lg transition-colors",
                emojiOpen
                  ? "bg-mint text-brand-text"
                  : "text-subtle hover:bg-inset hover:text-ink",
              )}
            >
              <IconSmile className="size-5" />
            </button>
            <Button
              type="submit"
              size="icon"
              aria-label={zhCN.message.send}
              title={zhCN.message.send}
              className="chat-send mb-0.5 size-9 rounded-full bg-send text-white hover:bg-send-hover disabled:opacity-40"
              disabled={
                !history.isSuccess ||
                (!draft.trim() && !pendingFiles.length) ||
                pendingFiles.some((item) => item.state !== "ready") ||
                agent?.enabled === false ||
                agentHasNoModel
              }
            >
              <IconSendNote className="size-5" />
            </Button>
          </div>
          {error && (
            <p role="alert" className="px-1 pt-1.5 text-xs text-destructive">
              {error}
            </p>
          )}
        </form>
      </div>

      <ImageLightbox
        images={lightboxImages}
        activeId={lightboxId}
        onClose={() => setLightboxId(null)}
        onSelect={(nextId) => setLightboxId(nextId)}
      />

      <Dialog.Root
        open={forwardIds !== null}
        onOpenChange={(open) => {
          if (!open) setForwardIds(null)
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="liquid-scrim fixed inset-0 z-40 bg-[var(--scrim)]" />
          <Dialog.Content className="liquid-dialog popover-surface fixed top-1/2 left-1/2 z-50 flex max-h-[80dvh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-xl p-5 outline-none">
            <Dialog.Title className="text-base font-bold text-ink">
              {zhCN.message.forwardDialogTitle}
            </Dialog.Title>
            <Dialog.Description className="text-xs text-subtle">
              {zhCN.message.forwardDialogDesc}
            </Dialog.Description>
            {forwardIds && (
              <p className="text-xs text-subtle">
                {fill(zhCN.message.multiSelected, {
                  count: forwardIds.length,
                })}
              </p>
            )}
            <div className="max-h-80 overflow-y-auto rounded-lg border border-line-soft p-1">
              {forwardTargets.isPending && (
                <p className="p-3 text-xs text-subtle">{zhCN.common.loading}</p>
              )}
              {forwardTargets.data?.items.map((item) => {
                const label =
                  item.type === "direct" ? item.peer.name : item.title
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={forwarding}
                    onClick={() => {
                      if (forwardIds) void doForward(item.id, forwardIds)
                    }}
                    className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left text-sm text-ink hover:bg-mint disabled:opacity-50"
                  >
                    <Avatar name={label} size="xs" />
                    <span className="truncate">{label}</span>
                  </button>
                )
              })}
            </div>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="ghost"
                className="self-end rounded-lg"
              >
                {zhCN.common.cancel}
              </Button>
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}

function toggleReactionLocal(
  message: Message,
  emoji: string,
  active: boolean,
): Message {
  const list = message.reactions ?? []
  const current = list.find((r) => r.emoji === emoji)
  let next = list
  if (active) {
    next = current
      ? list.map((r) =>
          r.emoji === emoji
            ? {
                ...r,
                count: r.reactedByMe ? r.count : r.count + 1,
                reactedByMe: true,
              }
            : r,
        )
      : [...list, { emoji, count: 1, reactedByMe: true }]
  } else if (current) {
    next =
      current.count <= 1
        ? list.filter((r) => r.emoji !== emoji)
        : list.map((r) =>
            r.emoji === emoji
              ? {
                  ...r,
                  count: r.reactedByMe ? r.count - 1 : r.count,
                  reactedByMe: false,
                }
              : r,
          )
  }
  if (!next.length) {
    const rest = { ...message }
    delete rest.reactions
    return rest
  }
  return { ...message, reactions: next }
}

function IconPanelIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M15 4v16" />
    </svg>
  )
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>
  const lower = text.toLowerCase()
  const needle = query.toLowerCase()
  const parts: { start: number; value: string; hit: boolean }[] = []
  let cursor = 0
  for (;;) {
    const idx = lower.indexOf(needle, cursor)
    if (idx === -1) break
    if (idx > cursor)
      parts.push({ start: cursor, value: text.slice(cursor, idx), hit: false })
    parts.push({
      start: idx,
      value: text.slice(idx, idx + needle.length),
      hit: true,
    })
    cursor = idx + needle.length
    if (parts.length > 80) break
  }
  if (cursor < text.length)
    parts.push({ start: cursor, value: text.slice(cursor), hit: false })
  if (!parts.length) return <>{text}</>
  return (
    <>
      {parts.map((part) =>
        part.hit ? (
          <mark
            key={`h-${part.start}`}
            className="rounded-sm bg-mint px-0.5 font-semibold text-brand-text"
          >
            {part.value}
          </mark>
        ) : (
          <span key={`t-${part.start}`}>{part.value}</span>
        ),
      )}
    </>
  )
}
