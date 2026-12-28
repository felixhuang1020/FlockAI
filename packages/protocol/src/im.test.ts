import { expect, test } from "bun:test"
import {
  groupInputSchema,
  inviteMemberSchema,
  sendMessageSchema,
} from "./index"

test("structured mention and group Agent notice inputs validate explicit IDs", () => {
  const a = crypto.randomUUID()
  const b = crypto.randomUUID()
  const message = sendMessageSchema.parse({
    clientMessageId: a,
    text: "请协助",
    mentionActorIds: [b],
    confirmedTools: ["draft_action"],
  })
  expect(message.mentionActorIds).toEqual([b])
  expect(
    sendMessageSchema.safeParse({
      clientMessageId: a,
      text: "x",
      mentionActorIds: "not-an-array",
    }).success,
  ).toBe(false)
  expect(
    sendMessageSchema.safeParse({
      clientMessageId: a,
      text: "x",
      confirmedTools: ["Bad Name"],
    }).success,
  ).toBe(false)
  expect(
    groupInputSchema.safeParse({
      type: "group",
      title: "群",
      agentActorIds: [a],
    }).success,
  ).toBe(false)
  expect(
    groupInputSchema.parse({
      type: "group",
      title: "群",
      agentActorIds: [a],
      agentDataNoticeAccepted: true,
    }).agentActorIds,
  ).toEqual([a])
  expect(
    groupInputSchema.safeParse({ type: "group", title: "空群" }).success,
  ).toBe(true)
  expect(
    inviteMemberSchema.safeParse({
      actorId: a,
      agentDataNoticeAccepted: false,
    }).success,
  ).toBe(false)
})
