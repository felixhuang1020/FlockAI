"use client"

import type { AgentAvatar, AgentColor } from "@flockai/protocol"
import { allowedReactionEmojis, type Message } from "@flockai/protocol"
import { useEffect, useRef, useState } from "react"
import { agentPalette } from "@/components/agent-avatar"
import { Avatar } from "@/components/avatar"
import {
  IconCheckCheck,
  IconForward,
  IconMore,
  IconPin,
  IconReply,
  IconSmile,
  IconTrash,
} from "@/components/icons"
import { fill, zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"
import { AttachmentGallery } from "./attachment-gallery"
import { timeLabel } from "./message-utils"
import { SafeMarkdown } from "./safe-markdown"

const reactionQuick = allowedReactionEmojis.slice(0, 8)

export function MessageItem({
  message,
  mine,
  author,
  authorImage,
  agent,
  inGroup,
  isAgent = false,
  mentioned = false,
  receiptCount,
  showReadTick = false,
  selectMode,
  selectedForMulti,
  canRecall,
  onToggleSelect,
  onStartSelect,
  onReply,
  onReact,
  onRecall,
  onForward,
  onJumpToQuote,
  onOpenImage,
  highlight = false,
}: {
  message: Message
  mine: boolean
  author: string
  authorImage?: string | null
  agent?: { avatar: AgentAvatar; color?: AgentColor } | undefined
  inGroup: boolean
  isAgent?: boolean
  mentioned?: boolean
  receiptCount?: number
  showReadTick?: boolean
  selectMode: boolean
  selectedForMulti: boolean
  canRecall: boolean
  onToggleSelect: (id: string) => void
  onStartSelect: (id: string) => void
  onReply: (message: Message) => void
  onReact: (messageId: string, emoji: string, active: boolean) => void
  onRecall: (message: Message) => void
  onForward: (ids: string[]) => void
  onJumpToQuote: (id: string) => void
  onOpenImage: (id: string) => void
  highlight?: boolean
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(
    null,
  )
  const [reactOpen, setReactOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  const rootRef = useRef<HTMLLIElement>(null)
  const selectModeRef = useRef(selectMode)
  selectModeRef.current = selectMode

  useEffect(() => {
    const node = rootRef.current
    if (!node) return
    const onContextMenu = (event: MouseEvent) => {
      if (selectModeRef.current) return
      event.preventDefault()
      setMenuPoint({
        x: Math.min(event.clientX, window.innerWidth - 190),
        y: Math.min(event.clientY, window.innerHeight - 260),
      })
      setMenuOpen(true)
      setReactOpen(false)
    }
    node.addEventListener("contextmenu", onContextMenu)
    return () => node.removeEventListener("contextmenu", onContextMenu)
  }, [])

  useEffect(() => {
    if (!menuOpen && !reactOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false)
        setReactOpen(false)
      }
    }
    const onDown = (event: MouseEvent) => {
      if (
        rootRef.current &&
        event.target instanceof Node &&
        rootRef.current.contains(event.target)
      )
        return
      setMenuOpen(false)
      setMenuPoint(null)
      setReactOpen(false)
    }
    document.addEventListener("keydown", onKey)
    document.addEventListener("mousedown", onDown)
    return () => {
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("mousedown", onDown)
    }
  }, [menuOpen, reactOpen])

  const text = message.parts[0]?.text ?? ""
  const hasAttachments = !!message.attachments?.length

  if (message.status === "recalled") {
    return (
      <li
        data-seq={message.seq}
        data-message-id={message.id}
        className={cn("flex w-full", mine ? "justify-end" : "justify-start")}
      >
        <div className="motion-arrive rounded-lg bg-fill-soft px-3 py-1.5 text-xs italic text-subtle">
          {zhCN.message.recalledText}
        </div>
      </li>
    )
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    } catch {
      // Clipboard permission unavailable; no fake success.
    }
    setMenuOpen(false)
    setMenuPoint(null)
  }

  return (
    <li
      ref={rootRef}
      data-seq={message.seq}
      data-message-id={message.id}
      className={cn(
        "group flex w-full gap-2",
        selectMode && "items-center",
        mine ? "flex-row-reverse" : "flex-row items-start",
        highlight && "highlight-flash rounded-lg bg-mint/80 transition-colors",
      )}
    >
      {selectMode && (
        <label className="flex shrink-0 items-center px-1">
          <input
            type="checkbox"
            aria-label={fill(zhCN.message.multiSelected, {
              count: message.seq,
            })}
            checked={selectedForMulti}
            onChange={() => onToggleSelect(message.id)}
            className="size-4 accent-primary"
          />
        </label>
      )}
      {!mine && (
        <div className="mt-5 hidden sm:block">
          <Avatar
            name={author}
            image={authorImage}
            shape={agent?.avatar}
            color={agent?.color}
            isAgent={isAgent}
            size="sm"
          />
        </div>
      )}
      <div
        className={cn(
          "flex min-w-0 flex-col gap-0.5",
          message.attachments?.some((a) => a.kind === "image")
            ? "w-[min(80%,22rem)]"
            : "max-w-[min(82%,34rem)]",
          mine ? "items-end" : "items-start",
        )}
      >
        {!mine && (inGroup || isAgent) && (
          <span className="flex items-center gap-1 px-1 text-xs font-medium text-subtle">
            {author}
            {inGroup && agent?.color && (
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full"
                style={{ background: agentPalette[agent.color][1] }}
              />
            )}
            {isAgent && (
              <span className="rounded bg-mint px-1 py-0.5 text-[10px] font-semibold text-brand-text">
                {zhCN.message.agentTag}
              </span>
            )}
          </span>
        )}

        <div className="relative max-w-full">
          {menuOpen && (
            <div
              role="menu"
              aria-label={zhCN.message.moreAria}
              style={
                menuPoint ? { left: menuPoint.x, top: menuPoint.y } : undefined
              }
              className={cn(
                "popover-surface z-30 flex w-44 flex-col rounded-lg p-1 text-xs",
                menuPoint
                  ? "fixed"
                  : cn(
                      "absolute bottom-full mb-1",
                      mine ? "right-0" : "left-0",
                    ),
              )}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false)
                  setMenuPoint(null)
                  onReply(message)
                }}
                className="flex items-center gap-2 rounded-md px-3 py-2 text-left text-ink hover:bg-mint"
              >
                <IconReply className="size-3.5" />
                {zhCN.message.menuReply}
              </button>
              {!!text && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuPoint(null)
                    void copyText()
                  }}
                  className="rounded-md px-3 py-2 text-left text-ink hover:bg-mint"
                >
                  {zhCN.message.copyText}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false)
                  onForward([message.id])
                }}
                className="flex items-center gap-2 rounded-md px-3 py-2 text-left text-ink hover:bg-mint"
              >
                <IconForward className="size-3.5" />
                {zhCN.message.forward}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false)
                  onStartSelect(message.id)
                }}
                className="flex items-center gap-2 rounded-md px-3 py-2 text-left text-ink hover:bg-mint"
              >
                <IconPin className="size-3.5" />
                {zhCN.message.multiSelect}
              </button>
              {canRecall && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    setMenuPoint(null)
                    onRecall(message)
                  }}
                  className="flex items-center gap-2 rounded-md px-3 py-2 text-left text-destructive hover:bg-mint"
                >
                  <IconTrash className="size-3.5" />
                  {zhCN.message.recall}
                </button>
              )}
            </div>
          )}

          {reactOpen && (
            <fieldset
              aria-label={zhCN.message.reactionEmoji}
              className={cn(
                "popover-surface absolute -top-11 z-30 flex items-center gap-0.5 rounded-full px-1.5 py-1",
                mine ? "right-0" : "left-0",
              )}
            >
              {reactionQuick.map((emoji, index) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={emoji}
                  onClick={() => {
                    const active = !message.reactions?.find(
                      (r) => r.emoji === emoji,
                    )?.reactedByMe
                    onReact(message.id, emoji, active)
                    setReactOpen(false)
                  }}
                  style={{ animationDelay: `${index * 24}ms` }}
                  className="emoji-item emoji-stagger grid size-8 place-items-center rounded-full text-base hover:bg-mint"
                >
                  {emoji}
                </button>
              ))}
            </fieldset>
          )}

          {/* Desktop hover toolbar */}
          <div
            className={cn(
              "absolute -top-9 z-20 hidden items-center gap-0.5 motion-toolbar liquid-surface rounded-lg border border-line-soft px-1 py-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 md:flex",
              mine ? "right-0" : "left-0",
            )}
          >
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              aria-label={zhCN.message.reactionEmoji}
              title={zhCN.message.emojiTitle}
              onClick={(event) => {
                event.stopPropagation()
                setReactOpen((value) => !value)
                setMenuOpen(false)
              }}
              className="grid size-7 place-items-center rounded-md text-subtle hover:bg-mint hover:text-brand-text"
            >
              <IconSmile className="size-4" />
            </button>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              aria-label={zhCN.message.replyAction}
              title={zhCN.message.replyAria}
              onClick={() => onReply(message)}
              className="grid size-7 place-items-center rounded-md text-subtle hover:bg-mint hover:text-brand-text"
            >
              <IconReply className="size-4" />
            </button>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              aria-label={zhCN.message.moreAria}
              title={zhCN.message.moreActions}
              aria-expanded={menuOpen}
              onClick={(event) => {
                event.stopPropagation()
                setMenuPoint(null)
                setMenuOpen((value) => !value)
                setReactOpen(false)
              }}
              className="grid size-7 place-items-center rounded-md text-subtle hover:bg-mint hover:text-brand-text"
            >
              <IconMore className="size-4" />
            </button>
          </div>

          <div
            className={cn(
              "chat-bubble bubble-enter min-w-0 wrap-anywhere px-3 py-2 text-[15px] leading-6",
              hasAttachments || message.reply ? "flex flex-col gap-2" : "",
              mine
                ? "rounded-xl rounded-tr-[4px] bg-bubble-mine text-bubble-mine-ink"
                : "rounded-xl rounded-tl-[4px] bg-bubble-peer text-bubble-peer-ink",
            )}
          >
            {message.forwarded && (
              <span className="flex items-center gap-1 text-xs text-subtle">
                <IconForward className="size-3" />
                {zhCN.message.forwardedLabel}
              </span>
            )}
            {message.reply &&
              (message.reply.visible ? (
                <button
                  type="button"
                  aria-label={zhCN.message.jumpToQuote}
                  onClick={(event) => {
                    event.stopPropagation()
                    onJumpToQuote(
                      message.reply?.visible ? message.reply.id : "",
                    )
                  }}
                  className="block rounded-r-md border-l-2 border-primary/60 bg-primary/8 px-2 py-1 text-left text-xs text-subtle hover:bg-primary/15"
                >
                  <span className="line-clamp-2">{message.reply.excerpt}</span>
                </button>
              ) : (
                <blockquote className="rounded-r-md border-l-2 border-line bg-fill-soft/60 px-2 py-1 text-xs text-subtle">
                  {zhCN.message.quoteHidden}
                </blockquote>
              ))}
            {hasAttachments && message.attachments && (
              <AttachmentGallery
                attachments={message.attachments}
                mine={mine}
                onOpenImage={onOpenImage}
              />
            )}
            {!!text &&
              (message.format === "markdown" ? (
                <SafeMarkdown text={text} />
              ) : (
                <p className="whitespace-pre-wrap wrap-anywhere">{text}</p>
              ))}
          </div>
        </div>

        {message.reactions && message.reactions.length > 0 && (
          <div className="mt-0.5 flex flex-wrap gap-1 px-0.5">
            {message.reactions.map((reaction) => (
              <button
                key={`${reaction.emoji}-${reaction.count}-${reaction.reactedByMe}`}
                type="button"
                aria-pressed={reaction.reactedByMe}
                onClick={() =>
                  onReact(message.id, reaction.emoji, !reaction.reactedByMe)
                }
                className={cn(
                  "motion-press reaction-pop rounded-full border px-2 py-0.5 text-xs shadow-sm",
                  reaction.reactedByMe
                    ? "border-primary/30 bg-mint text-brand-text"
                    : "border-line-soft bg-surface text-subtle hover:bg-mint/50",
                )}
              >
                {reaction.emoji} {reaction.count}
              </button>
            ))}
          </div>
        )}

        <div
          className={cn(
            "flex items-center gap-1.5 px-1 text-[11px] text-subtle",
            mine ? "flex-row" : "flex-row-reverse",
          )}
        >
          <span>{timeLabel(message.createdAt)}</span>
          {mentioned && (
            <span className="text-brand-text">{zhCN.message.mentionedYou}</span>
          )}
          {mine &&
            (showReadTick ? (
              <span
                role="img"
                aria-label={
                  (receiptCount ?? 0) > 0
                    ? zhCN.message.readByMe
                    : zhCN.message.delivered
                }
                title={
                  (receiptCount ?? 0) > 0
                    ? zhCN.message.readByMe
                    : zhCN.message.delivered
                }
                className="inline-flex items-center"
              >
                {(receiptCount ?? 0) > 0 ? (
                  <IconCheckCheck
                    key="read"
                    className="tick-pop size-4 text-read-tick"
                  />
                ) : (
                  <IconCheckCheck className="size-3.5 text-subtle" />
                )}
              </span>
            ) : receiptCount !== undefined ? (
              <span className="inline-flex items-center gap-0.5">
                <IconCheckCheck className="size-3 text-subtle" />
                {receiptCount > 0 ? `${receiptCount} 人已读` : ""}
              </span>
            ) : null)}
          <button
            type="button"
            aria-label={zhCN.message.moreAria}
            onClick={() => setMenuOpen((value) => !value)}
            className="inline-flex size-6 items-center justify-center rounded-md text-subtle hover:bg-mint hover:text-brand-text md:hidden"
          >
            <IconMore className="size-3.5" />
          </button>
          {copied && (
            <span role="status" className="text-brand-text">
              {zhCN.message.copiedText}
            </span>
          )}
        </div>
      </div>
    </li>
  )
}
