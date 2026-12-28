import { expect, test } from "bun:test"
import type { Message } from "@flockai/protocol"
import { mergeHistory } from "./history"

function row(seq: string): Message {
  return {
    id: seq,
    conversationId: "conversation",
    senderActorId: "actor",
    clientMessageId: seq,
    seq,
    parts: [{ type: "text", text: seq }],
    status: "completed",
    createdAt: "2026-01-01T00:00:00.000Z",
  }
}

test("merges duplicate and out-of-order messages without advancing past a gap", () => {
  const a = row("1")
  const c = row("3")
  const gap = mergeHistory(
    { items: [a], hasOlder: false, coveredThrough: "1" },
    [c, c],
  )
  expect(gap.items.map((message) => message.seq)).toEqual(["1", "3"])
  expect(gap.coveredThrough).toBe("1")
  const repaired = mergeHistory(gap, [row("2"), c])
  expect(repaired.items.map((message) => message.seq)).toEqual(["1", "2", "3"])
  expect(repaired.coveredThrough).toBe("3")
})

test("tracks contiguous sequence numbers past Number.MAX_SAFE_INTEGER", () => {
  const previous = row("9007199254740992")
  const result = mergeHistory(
    {
      items: [previous],
      hasOlder: true,
      coveredThrough: previous.seq,
    },
    [row("9007199254740994"), row("9007199254740993")],
  )
  expect(result.coveredThrough).toBe("9007199254740994")
  expect(result.items.map((message) => message.seq)).toEqual([
    "9007199254740992",
    "9007199254740993",
    "9007199254740994",
  ])
})
