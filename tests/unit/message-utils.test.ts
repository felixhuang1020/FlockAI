import { expect, test } from "bun:test"
import { pushRecentEmoji } from "../../apps/web/src/features/im/emoji-data"
import type { GroupNotice, Message } from "@flockai/protocol"
import {
  firstUnreadSeqAtEntry,
  formatActivityLabel,
  mergeTimelineEntries,
  pruneMentionsFromText,
  removeMentionFromText,
} from "../../apps/web/src/features/im/message-utils"

function msg(id: string, seq: string): Message {
  return {
    id,
    conversationId: "c1",
    senderActorId: "a1",
    clientMessageId: id,
    seq,
    parts: [{ type: "text", text: seq }],
    status: "completed",
    createdAt: "2026-12-28T10:00:00.000Z",
  }
}

function notice(id: string, boundarySeq: string): GroupNotice {
  return {
    id,
    boundarySeq,
    text: `通知${id}`,
    createdAt: "2026-12-28T10:00:01.000Z",
  }
}

test("merges notices after their boundary message and at the top for boundary 0", () => {
  const entries = mergeTimelineEntries(
    [msg("m1", "1"), msg("m2", "2"), msg("m3", "3")],
    [notice("n0", "0"), notice("n2", "2"), notice("n0b", "0")],
  )
  expect(entries.map((e) => e.key)).toEqual([
    "n-n0",
    "n-n0b",
    "m-m1",
    "m-m2",
    "n-n2",
    "m-m3",
  ])
  const deduped = mergeTimelineEntries(
    [msg("m1", "1")],
    [notice("n2", "0"), notice("n2", "0")],
  )
  expect(deduped.filter((e) => e.kind === "notice").length).toBe(1)
})

test("formats Chinese activity labels with today, yesterday, weekday and date", () => {
  const now = new Date(2026, 11, 28, 15, 0, 0)
  expect(
    formatActivityLabel(new Date(2026, 11, 28, 12, 5).toISOString(), now),
  ).toBe("12:05")
  expect(
    formatActivityLabel(new Date(2026, 11, 27, 10, 0).toISOString(), now),
  ).toBe("昨天")
  const weekLabel = formatActivityLabel(
    new Date(2026, 11, 25, 10, 0).toISOString(),
    now,
  )
  expect(weekLabel).toContain("周")
  expect(
    formatActivityLabel(new Date(2026, 9, 1, 10, 0).toISOString(), now),
  ).toBe("2026/10/1")
})

test("keeps mentions and text in sync both ways", () => {
  const members = [
    { actorId: "u1", name: "张三" },
    { actorId: "u2", name: "李四" },
  ]
  expect(
    pruneMentionsFromText("你好 @张三 看一下", ["u1", "u2"], members),
  ).toEqual(["u1"])
  expect(removeMentionFromText("请 @张三 看一下", "张三")).toBe("请 看一下")
  expect(removeMentionFromText("请 @张三 看一下 @张三", "张三")).toBe(
    "请 看一下 @张三",
  )
})

test("finds first incoming unread message at entry boundary and stops tracking after initial load", () => {
  const list = [
    msg("1", "1"),
    { ...msg("2", "2"), senderActorId: "me" },
    { ...msg("3", "3"), senderActorId: "other" },
    { ...msg("4", "4"), senderActorId: "other" },
  ]
  expect(firstUnreadSeqAtEntry(list, "me", "1")).toBe("3")
  expect(firstUnreadSeqAtEntry(list, "me", "3")).toBe("4")
  expect(firstUnreadSeqAtEntry(list, "me", "4")).toBeNull()
})

test("pushes recent emojis with dedupe and max size cap", () => {
  expect(pushRecentEmoji(["😀", "👍"], "👍")).toEqual(["👍", "😀"])
  expect(pushRecentEmoji(["a", "b", "c"], "d", 3)).toEqual(["d", "a", "b"])
})
