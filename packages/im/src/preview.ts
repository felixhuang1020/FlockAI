// Converts markdown message text into a compact single-line preview for list/quote display.
export function markdownToPlainText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```/g, " "))
    .replace(/!\[([^\]]*)\]\([^)\s]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)\s]*\)/g, "$1")
    .replace(/`+/g, "")
    .replace(/(\*\*|__)/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()
}

export function normalizePreviewNames(value: unknown): string[] {
  let list: unknown = value
  if (typeof list === "string") {
    try {
      list = JSON.parse(list)
    } catch {
      return []
    }
  }
  if (!Array.isArray(list)) return []
  return list
    .filter(
      (item): item is string =>
        typeof item === "string" && item.trim().length > 0,
    )
    .slice(0, 4)
}

export function normalizeQuickPrompts(value: unknown): string[] {
  const arr = typeof value === "string" ? safeParseArray(value) : value
  if (!Array.isArray(arr)) return []
  return arr
    .filter(
      (item): item is string =>
        typeof item === "string" && item.trim().length > 0,
    )
    .map((item) => item.trim().slice(0, 60))
    .slice(0, 4)
}

function safeParseArray(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}
