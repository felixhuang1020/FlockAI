export type ExtractedLink = {
  url: string
  host: string
}

// Exclude whitespace, angle quotes and CJK/fullwidth punctuation so Chinese prose
// immediately following a URL (e.g. "https://a.com/path。下一句") is not swallowed.
const urlPattern = /https?:\/\/[^\s<>"'`　-〿＀-￯]+/gi
const maxUrlLength = 2048

function trimTrailingPunctuation(value: string): string {
  let next = value.replace(/[.,;:!?，。；：！？、）》」』]+$/u, "")
  while (next.endsWith(")")) {
    const opens = (next.match(/\(/g) ?? []).length
    const closes = (next.match(/\)/g) ?? []).length
    if (closes <= opens) break
    next = next.slice(0, -1)
  }
  return next
}

/**
 * Pure text URL extraction for shared links. Never performs any network request.
 * Only http/https URLs without embedded credentials are returned, deduplicated per message.
 */
export function extractSafeLinks(
  text: string,
  maxPerMessage = 5,
): ExtractedLink[] {
  if (!text?.toLowerCase().includes("http")) return []
  const results: ExtractedLink[] = []
  const seen = new Set<string>()
  for (const match of text.matchAll(urlPattern)) {
    if (results.length >= maxPerMessage) break
    const candidate = trimTrailingPunctuation(match[0] ?? "")
    if (!candidate || candidate.length > maxUrlLength) continue
    const parsed = URL.parse(candidate)
    if (
      !parsed ||
      (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    )
      continue
    if (!parsed.hostname || parsed.hostname.length > 253) continue
    const normalized = `${parsed.protocol}//${parsed.host}${parsed.pathname}${parsed.search}`
    if (normalized.length > maxUrlLength || seen.has(normalized)) continue
    seen.add(normalized)
    results.push({ url: normalized, host: parsed.hostname.toLowerCase() })
  }
  return results
}
