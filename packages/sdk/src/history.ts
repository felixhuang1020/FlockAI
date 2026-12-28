import type { Message } from "@flockai/protocol"

export type History = {
  items: Message[]
  hasOlder: boolean
  coveredThrough: string
  membershipVersion?: number
}

export function compareSeq(a: string, b: string) {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)
}

export function mergeHistory(
  current: History,
  incoming: Message[],
  hasOlder = current.hasOlder,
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
  return { ...current, items, hasOlder, coveredThrough: cursor.toString() }
}
