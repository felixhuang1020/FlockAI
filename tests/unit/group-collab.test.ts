import { expect, test } from "bun:test"
import { groupSharedQuerySchema, updateGroupSchema } from "@flockai/protocol"
import { extractSafeLinks } from "../../packages/shared/src/links"

test("extractSafeLinks keeps http(s) without credentials/fragments and trims punctuation", () => {
  const links = extractSafeLinks(
    "看这个 https://user:secret@Example.COM:8443/docs/a?q=1#part。还有 https://example.org/wiki/T_(1) 以及 http://169.254.169.254/latest/meta-data",
  )
  expect(links).toEqual([
    { url: "https://example.com:8443/docs/a?q=1", host: "example.com" },
    { url: "https://example.org/wiki/T_(1)", host: "example.org" },
    {
      url: "http://169.254.169.254/latest/meta-data",
      host: "169.254.169.254",
    },
  ])
})

test("extractSafeLinks rejects unsafe schemes, dedupes and caps per message", () => {
  expect(
    extractSafeLinks(
      "javascript:alert(1) file:///etc/passwd http:// https://example.com/same https://example.com/same",
    ),
  ).toEqual([{ url: "https://example.com/same", host: "example.com" }])

  const many = Array.from(
    { length: 8 },
    (_, i) => `https://host${i}.example.com/x`,
  ).join(" ")
  expect(extractSafeLinks(many)).toHaveLength(5)
  expect(extractSafeLinks(many, 2)).toHaveLength(2)
  expect(extractSafeLinks("")).toEqual([])
  expect(extractSafeLinks("见https://a.example.com/p。后面紧接中文")).toEqual([
    { url: "https://a.example.com/p", host: "a.example.com" },
  ])
})

test("group update and shared query schemas validate policies, avatar and cursor", () => {
  const id = crypto.randomUUID()
  expect(updateGroupSchema.safeParse({ invitePolicy: "all" }).success).toBe(
    true,
  )
  expect(
    updateGroupSchema.safeParse({ avatarAttachmentId: null }).success,
  ).toBe(true)
  expect(
    updateGroupSchema.safeParse({
      editInfoPolicy: "all",
      avatarAttachmentId: id,
    }).success,
  ).toBe(true)
  expect(updateGroupSchema.safeParse({}).success).toBe(false)
  expect(
    updateGroupSchema.safeParse({ invitePolicy: "everyone" }).success,
  ).toBe(false)
  expect(
    updateGroupSchema.safeParse({ invitePolicy: "all", role: "admin" }).success,
  ).toBe(false)

  const defaulted = groupSharedQuerySchema.safeParse({})
  expect(defaulted.success && defaulted.data.kind).toBe("image")
  const cursor = `${12}~${id}`
  expect(
    groupSharedQuerySchema.safeParse({ kind: "link", cursor }).success,
  ).toBe(true)
  expect(
    groupSharedQuerySchema.safeParse({ kind: "file", cursor: "bad" }).success,
  ).toBe(false)
})
