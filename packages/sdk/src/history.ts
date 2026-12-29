import type { GroupNotice, Message, ReactionResult } from "@flockai/protocol"

export type History = {
  items: Message[]
  hasOlder: boolean
  coveredThrough: string
  membershipVersion?: number
  notices?: GroupNotice[]
}

export function compareSeq(a: string, b: string) {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)
}

export function mergeHistory(
  current: History,
  incoming: Message[],
  hasOlder = current.hasOlder,
  notices?: GroupNotice[],
): History {
  const unique = new Map(current.items.map((message) => [message.id, message]))
  for (const message of incoming) unique.set(message.id, message)
  const items = [...unique.values()].sort((a, b) => compareSeq(a.seq, b.seq))
  let cursor = BigInt(current.coveredThrough)
  for (const message of items) {
    const seq = BigInt(message.seq)
    if (seq === cursor + 1n) cursor = seq
    if (seq > cursor) break
  }
  const mergedNotices = notices?.length
    ? [
        ...(current.notices ?? []).filter(
          (existing) => !notices.some((item) => item.id === existing.id),
        ),
        ...notices,
      ]
    : current.notices
  return {
    ...current,
    items,
    hasOlder,
    coveredThrough: cursor.toString(),
    ...(mergedNotices ? { notices: mergedNotices } : {}),
  }
}

export function applyReactionEvent(
  current: History,
  payload: ReactionResult,
): History {
  let changed = false
  const items = current.items.map((message) => {
    if (message.id !== payload.messageId) return message
    changed = true
    const next = { ...message }
    if (payload.reactions.length) next.reactions = payload.reactions
    else delete next.reactions
    return next
  })
  return changed ? { ...current, items } : current
}
