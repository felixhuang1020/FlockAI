import type { GroupNotice, Message } from "@flockai/protocol"

export type TimelineEntry =
  | { kind: "message"; key: string; message: Message }
  | { kind: "notice"; key: string; notice: GroupNotice }

// Notices with boundarySeq B render right after message seq B (and at top for B = 0).
export function mergeTimelineEntries(
  messages: Message[],
  notices: GroupNotice[] = [],
): TimelineEntry[] {
  const tagged: {
    sortSeq: bigint
    tie: number
    entry: TimelineEntry
  }[] = []
  messages.forEach((message, index) => {
    tagged.push({
      sortSeq: BigInt(message.seq),
      tie: index * 2,
      entry: { kind: "message", key: `m-${message.id}`, message },
    })
  })
  const sortedNotices = [...notices].sort((a, b) => {
    const diff = BigInt(a.boundarySeq) - BigInt(b.boundarySeq)
    return diff === 0n
      ? a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
      : diff < 0n
        ? -1
        : 1
  })
  sortedNotices.forEach((notice, index) => {
    tagged.push({
      sortSeq: BigInt(notice.boundarySeq),
      tie: index * 2 + 1,
      entry: { kind: "notice", key: `n-${notice.id}`, notice },
    })
  })
  tagged.sort((a, b) =>
    a.sortSeq === b.sortSeq ? a.tie - b.tie : a.sortSeq < b.sortSeq ? -1 : 1,
  )
  // Deduplicate notices by id (paging overlap).
  const seen = new Set<string>()
  const result: TimelineEntry[] = []
  for (const item of tagged) {
    if (item.entry.kind === "notice") {
      if (seen.has(item.entry.notice.id)) continue
      seen.add(item.entry.notice.id)
    }
    result.push(item.entry)
  }
  return result
}

export function formatActivityLabel(iso: string, now = new Date()): string {
  const date = new Date(iso)
  const startToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime()
  const startDate = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime()
  const diffDays = Math.round((startToday - startDate) / 86_400_000)
  if (diffDays === 0) {
    return new Intl.DateTimeFormat("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date)
  }
  if (diffDays === 1) return "昨天"
  if (diffDays >= 2 && diffDays < 7) {
    return new Intl.DateTimeFormat("zh-CN", { weekday: "short" }).format(date)
  }
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`
}

export function dayKey(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso)
  return d.getFullYear() === now.getFullYear()
    ? `${d.getMonth() + 1}月${d.getDate()}日`
    : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}

export function timeLabel(iso: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso))
}

export function pruneMentionsFromText(
  text: string,
  mentionIds: string[],
  members: readonly { actorId: string; name: string }[],
): string[] {
  return mentionIds.filter((id) => {
    const member = members.find((m) => m.actorId === id)
    return member ? text.includes(`@${member.name}`) : false
  })
}

export function removeMentionFromText(text: string, name: string): string {
  const token = `@${name}`
  const index = text.indexOf(token)
  if (index === -1) return text
  let end = index + token.length
  if (text[end] === " ") end++
  const start = index
  return text.slice(0, start) + text.slice(end)
}

const avatarPalettes = [
  "bg-[#5b8def] text-white dark:bg-[#274d82] dark:text-[#cfe2ff]",
  "bg-[#8b6fd8] text-white dark:bg-[#3d3166] dark:text-[#e2d7ff]",
  "bg-[#e0745b] text-white dark:bg-[#5a2e22] dark:text-[#ffd2c4]",
  "bg-[#2fa896] text-white dark:bg-[#154d44] dark:text-[#b7f2e6]",
  "bg-[#b97a12] text-white dark:bg-[#543f19] dark:text-[#ffe1a6]",
  "bg-[#d65a86] text-white dark:bg-[#552336] dark:text-[#ffc4d8]",
] as const

export function avatarToneFor(name: string): string {
  let hash = 0
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return avatarPalettes[hash % avatarPalettes.length] ?? avatarPalettes[0]
}

export function toggleReactionInHistory<
  T extends {
    id: string
    reactions?: { emoji: string; count: number; reactedByMe: boolean }[]
  },
>(item: T, emoji: string, active: boolean): T {
  const existing = item.reactions ?? []
  const current = existing.find((r) => r.emoji === emoji)
  let next = existing
  if (active) {
    next = current
      ? existing.map((r) =>
          r.emoji === emoji
            ? {
                ...r,
                count: r.reactedByMe ? r.count : r.count + 1,
                reactedByMe: true,
              }
            : r,
        )
      : [...existing, { emoji, count: 1, reactedByMe: true }]
  } else if (current) {
    next =
      current.count <= 1
        ? existing.filter((r) => r.emoji !== emoji)
        : existing.map((r) =>
            r.emoji === emoji
              ? {
                  ...r,
                  count: r.reactedByMe ? r.count - 1 : r.count,
                  reactedByMe: false,
                }
              : r,
          )
  }
  return next.length
    ? { ...item, reactions: next }
    : { ...item, reactions: undefined }
}

export function firstUnreadSeqAtEntry(
  messages: readonly { seq: string; senderActorId: string }[],
  myActorId: string,
  readBoundarySeq: string,
): string | null {
  for (const message of messages) {
    if (
      message.senderActorId !== myActorId &&
      BigInt(message.seq) > BigInt(readBoundarySeq)
    )
      return message.seq
  }
  return null
}
