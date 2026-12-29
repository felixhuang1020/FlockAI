import { expect, test } from "bun:test"
import {
  attachmentKind,
  isSafePlainText,
  matchesBinaryMagic,
  sanitizeFileName,
} from "./attachments"

test("strips path traversal, control characters and dot prefixes from file names", () => {
  expect(sanitizeFileName("../../etc/passwd")).toBe("passwd")
  expect(sanitizeFileName("C:\\fakepath\\photo 1.png")).toBe("photo 1.png")
  expect(sanitizeFileName(".../.report.pdf...")).toBe("report.pdf")
  expect(sanitizeFileName("a\u0000b\u001bc.txt")).toBe("abc.txt")
  expect(sanitizeFileName("..")).toBe("attachment")
  expect(sanitizeFileName("  ")).toBe("attachment")
  const long = `${"长".repeat(250)}.png`
  expect(Array.from(sanitizeFileName(long)).length).toBe(200)
})

test("verifies image and PDF magic bytes instead of trusting declared MIME", () => {
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0,
  ])
  expect(matchesBinaryMagic("image/png", png)).toBe(true)
  expect(matchesBinaryMagic("image/jpeg", png)).toBe(false)
  expect(
    matchesBinaryMagic("image/gif", new TextEncoder().encode("GIF89a...")),
  ).toBe(true)
  const webp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
  ])
  expect(matchesBinaryMagic("image/webp", webp)).toBe(true)
  expect(matchesBinaryMagic("image/png", webp)).toBe(false)

  const html = new TextEncoder().encode("<script>alert(1)</script>")
  expect(matchesBinaryMagic("image/png", html)).toBe(false)
  expect(matchesBinaryMagic("application/pdf", html)).toBe(false)

  const pdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj")
  expect(matchesBinaryMagic("application/pdf", pdf)).toBe(true)
  const latePdf = new Uint8Array(1050).fill(0x20)
  latePdf.set(pdf, 1025)
  expect(matchesBinaryMagic("application/pdf", latePdf)).toBe(false)
})

test("rejects invalid UTF-8 and control characters in plain text files", () => {
  expect(
    isSafePlainText(new TextEncoder().encode("你好，世界\n第二行\tok")),
  ).toBe(true)
  expect(isSafePlainText(new Uint8Array([0xff, 0xfe, 0x41]))).toBe(false)
  expect(isSafePlainText(new Uint8Array([0x61, 0x00, 0x62]))).toBe(false)
  expect(isSafePlainText(new Uint8Array([0x1b, 0x5b, 0x33, 0x31, 0x6d]))).toBe(
    false,
  )
})

test("classifies allowed attachment MIME types", () => {
  expect(attachmentKind("image/png")).toBe("image")
  expect(attachmentKind("image/webp")).toBe("image")
  expect(attachmentKind("application/pdf")).toBe("file")
  expect(attachmentKind("text/plain")).toBe("file")
})
