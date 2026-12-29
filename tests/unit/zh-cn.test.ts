import { expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fill, zhCN } from "../../apps/web/src/lib/i18n/zh-cn"

function collectStrings(value: unknown): string[] {
  if (typeof value === "string") return [value]
  if (Array.isArray(value)) return value.flatMap(collectStrings)
  if (value && typeof value === "object")
    return Object.values(value).flatMap(collectStrings)
  return []
}

test("fills parameters and rejects missing parameters cleanly", () => {
  expect(fill(zhCN.connection.memberCountLine, { count: 5 })).toBe("5 位成员")
  expect(fill("A{name}B{other}", { name: "林" })).toBe("A林B")
})

test("dictionary values contain no English business terms or forbidden words", () => {
  const strings = collectStrings(zhCN)
  expect(strings.length).toBeGreaterThan(200)
  const allowed = new Set([
    "FlockAI",
    "MB",
    "Shift",
    "Esc",
    "ID",
    "PDF",
    "OpenAI",
    "Anthropic",
    "Responses",
    "Chat",
    "Messages",
  ])
  for (const value of strings) {
    const clean = value.replace(/\{\w+\}/g, "")
    expect(clean).not.toMatch(/Agent|Markdown|Actor/i)
    const words = clean.match(/[A-Za-z]+/g) ?? []
    for (const word of words) expect(allowed.has(word)).toBe(true)
  }
})

test("source components have no hardcoded forbidden English strings in labels or text", () => {
  const srcDir = join(import.meta.dir, "../../apps/web/src")
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith(".tsx")) files.push(full)
    }
  }
  walk(srcDir)
  expect(files.length).toBeGreaterThan(15)
  for (const file of files) {
    const content = readFileSync(file, "utf8")
    // JSX text literal nodes (no braces/tags inside)
    for (const m of content.matchAll(/>([^<>{}]*)<\//g)) {
      const text = m[1]?.trim() ?? ""
      if (/Agent|Actor ID|Markdown/.test(text))
        throw new Error(`Forbidden JSX text in ${file}: ${text}`)
    }
    for (const m of content.matchAll(
      /(?:aria-label|placeholder|title)="([^"]*)"/g,
    )) {
      const text = m[1] ?? ""
      if (/Agent|Actor ID|Markdown/.test(text))
        throw new Error(`Forbidden label in ${file}: ${text}`)
    }
    for (const m of content.matchAll(
      /(?:aria-label|placeholder|title|label)="([^"]*\u4e00-\u9fff[^"]*)"/g,
    )) {
      throw new Error(`Hardcoded Chinese label in ${file}: ${m[1]}`)
    }
    for (const m of content.matchAll(
      />([^<>{}]*[\u4e00-\u9fff][^<>{}]*)<\//g,
    )) {
      throw new Error(`Hardcoded Chinese JSX text in ${file}: ${m[1]?.trim()}`)
    }
  }
})
