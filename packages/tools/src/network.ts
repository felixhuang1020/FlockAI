import { lookup as dnsLookup } from "node:dns/promises"
import { isIPv4, isIPv6 } from "node:net"

export type SsrfCode =
  | "INVALID_URL"
  | "UNSUPPORTED_PROTOCOL"
  | "CREDENTIALS_NOT_ALLOWED"
  | "BLOCKED_HOST"
  | "DNS_LOOKUP_FAILED"
  | "PRIVATE_ADDRESS"
  | "REDIRECT_LIMIT"
  | "HTTP_ERROR"
  | "UNSUPPORTED_CONTENT_TYPE"
  | "BODY_TOO_LARGE"
  | "RATE_LIMITED"

export class NetworkPolicyError extends Error {
  constructor(readonly code: SsrfCode) {
    super(code)
  }
}

function ipv4Parts(ip: string): number[] | undefined {
  if (!isIPv4(ip)) return undefined
  return ip.split(".").map(Number)
}

function ipv6Words(ip: string): number[] | undefined {
  if (!isIPv6(ip)) return undefined
  const lower = ip.toLowerCase()
  const halves = lower.split("::")
  if (halves.length > 2) return undefined
  const parseHalf = (half: string): number[] | undefined => {
    if (!half) return []
    const words: number[] = []
    for (const piece of half.split(":")) {
      if (piece.includes(".")) {
        const parts = ipv4Parts(piece)
        if (parts?.length !== 4) return undefined
        const [p0 = 0, p1 = 0, p2 = 0, p3 = 0] = parts
        words.push((p0 << 8) | p1, (p2 << 8) | p3)
      } else {
        const value = Number.parseInt(piece, 16)
        if (!Number.isInteger(value) || value < 0 || value > 0xffff)
          return undefined
        words.push(value)
      }
    }
    return words
  }
  const head = parseHalf(halves[0] ?? "")
  const tail = halves.length === 2 ? parseHalf(halves[1] ?? "") : []
  if (!head || !tail) return undefined
  if (halves.length === 1) return head.length === 8 ? head : undefined
  const missing = 8 - head.length - tail.length
  if (missing < 1) return undefined
  return [...head, ...new Array<number>(missing).fill(0), ...tail]
}

function partsToIpv4(parts: number[]): string {
  return parts.join(".")
}

export function isPublicIp(rawIp: string): boolean {
  const ip = rawIp.trim()
  const v4 = ipv4Parts(ip)
  if (v4) {
    const [a, b, c] = v4 as [number, number, number, number]
    if (a === 0 || a === 10 || a === 127) return false
    if (a === 169 && b === 254) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 192 && b === 168) return false
    if (a === 100 && b >= 64 && b <= 127) return false
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return false
    if (a === 192 && b === 88 && c === 99) return false
    if (a === 198 && (b === 18 || b === 19)) return false
    if (a === 198 && b === 51 && c === 100) return false
    if (a === 203 && b === 0 && c === 113) return false
    if (a >= 224) return false
    return true
  }
  const words = ipv6Words(ip)
  if (words?.length !== 8) return false
  const [w0 = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0, w5 = 0, w6 = 0, w7 = 0] = words
  const embeddedV4 = partsToIpv4([w6 >>> 8, w6 & 0xff, w7 >>> 8, w7 & 0xff])
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0) {
    if (w5 === 0xffff) return isPublicIp(embeddedV4) // ::ffff:0:0/96 IPv4-mapped
    return false // ::, ::1 and deprecated IPv4-compatible ::/96
  }
  if ((w0 & 0xfe00) === 0xfc00) return false // fc00::/7 ULA
  if ((w0 & 0xffc0) === 0xfe80) return false // fe80::/10 link-local
  if ((w0 & 0xff00) === 0xff00) return false // ff00::/8 multicast
  if (w0 === 0x2001 && w1 === 0x0db8) return false // documentation
  if (w0 === 0x2001 && w1 === 0x0000) return false // Teredo
  if (w0 === 0x2002) return false // 6to4 embeds an arbitrary IPv4 address
  if (w0 === 0x0100 && w1 === 0 && w2 === 0 && w3 === 0) return false // 100::/64 discard-only
  // NAT64 well-known prefix: evaluate the embedded IPv4 destination.
  if (w0 === 0x0064 && w1 === 0xff9b) return isPublicIp(embeddedV4)
  return true
}

export type LookupFn = (hostname: string) => Promise<string[]>

const defaultLookup: LookupFn = async (hostname) =>
  (await dnsLookup(hostname, { all: true, verbatim: true })).map(
    (entry) => entry.address,
  )

const blockedHostnames = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata",
  "instance-data",
])

function isBlockedHostname(hostname: string) {
  return (
    blockedHostnames.has(hostname) ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".home.arpa")
  )
}

export async function assertPublicUrl(
  rawUrl: string,
  options: { lookup?: LookupFn; allowHttp?: boolean } = {},
) {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new NetworkPolicyError("INVALID_URL")
  }
  if (
    url.protocol !== "https:" &&
    !(options.allowHttp && url.protocol === "http:")
  )
    throw new NetworkPolicyError("UNSUPPORTED_PROTOCOL")
  if (url.username || url.password)
    throw new NetworkPolicyError("CREDENTIALS_NOT_ALLOWED")
  const host = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "")
  if (
    isBlockedHostname(host) ||
    (!isIPv4(host) && !isIPv6(host) && !host.includes("."))
  )
    throw new NetworkPolicyError("BLOCKED_HOST")
  if (isIPv4(host) || isIPv6(host)) {
    if (!isPublicIp(host)) throw new NetworkPolicyError("PRIVATE_ADDRESS")
    return { url, addresses: [host] }
  }
  let addresses: string[]
  try {
    addresses = await (options.lookup ?? defaultLookup)(host)
  } catch {
    throw new NetworkPolicyError("DNS_LOOKUP_FAILED")
  }
  // Reject when any answer is private so round-robin DNS cannot pick an unchecked one.
  if (!addresses.length || addresses.some((ip) => !isPublicIp(ip)))
    throw new NetworkPolicyError("PRIVATE_ADDRESS")
  return { url, addresses }
}

export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>()

  constructor(
    private readonly maxHits: number,
    private readonly windowMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  allow(key: string): boolean {
    const cutoff = this.now() - this.windowMs
    const recent = (this.hits.get(key) ?? []).filter((time) => time > cutoff)
    if (recent.length >= this.maxHits) {
      this.hits.set(key, recent)
      return false
    }
    recent.push(this.now())
    this.hits.set(key, recent)
    if (this.hits.size > 10_000) {
      for (const [entry, times] of this.hits) {
        if (!times.some((time) => time > cutoff)) this.hits.delete(entry)
      }
    }
    return true
  }
}

export async function fetchPublicUrl(
  rawUrl: string,
  options: {
    lookup?: LookupFn
    fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>
    timeoutMs?: number
    maxBytes?: number
    maxRedirects?: number
    allowHttp?: boolean
    limiter?: SlidingWindowLimiter
    rateKey?: string
  } = {},
): Promise<{ status: number; contentType: string; text: string }> {
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 5_000, 100), 15_000)
  const maxBytes = Math.min(
    Math.max(options.maxBytes ?? 65_536, 1024),
    1_000_000,
  )
  const maxRedirects = Math.min(Math.max(options.maxRedirects ?? 2, 0), 5)
  if (options.limiter && !options.limiter.allow(options.rateKey ?? "default"))
    throw new NetworkPolicyError("RATE_LIMITED")

  const fetchImpl = options.fetchImpl ?? fetch
  let target = rawUrl
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const { url } = await assertPublicUrl(target, {
      lookup: options.lookup,
      allowHttp: options.allowHttp,
    })
    const signal = AbortSignal.timeout(timeoutMs)
    let response: Response
    try {
      response = await fetchImpl(url.href, {
        method: "GET",
        redirect: "manual",
        signal,
        headers: {
          accept: "text/plain, application/json",
          "user-agent": "FlockAI-Controlled-Tool/1.0",
        },
      })
    } catch (error) {
      if (signal.aborted) throw new NetworkPolicyError("HTTP_ERROR")
      throw error instanceof NetworkPolicyError
        ? error
        : new NetworkPolicyError("HTTP_ERROR")
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location")
      await response.body?.cancel().catch(() => undefined)
      if (!location || hop === maxRedirects)
        throw new NetworkPolicyError("REDIRECT_LIMIT")
      target = new URL(location, url).href
      continue
    }
    if (!response.ok) throw new NetworkPolicyError("HTTP_ERROR")
    const contentType =
      (response.headers.get("content-type") ?? "")
        .split(";")[0]
        ?.trim()
        .toLowerCase() ?? ""
    if (!contentType.startsWith("text/") && contentType !== "application/json")
      throw new NetworkPolicyError("UNSUPPORTED_CONTENT_TYPE")
    const declared = Number(response.headers.get("content-length"))
    if (Number.isFinite(declared) && declared > maxBytes)
      throw new NetworkPolicyError("BODY_TOO_LARGE")
    const reader = response.body?.getReader()
    if (!reader) return { status: response.status, contentType, text: "" }
    const chunks: Uint8Array[] = []
    let total = 0
    try {
      for (;;) {
        signal.throwIfAborted()
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          total += value.byteLength
          if (total > maxBytes) throw new NetworkPolicyError("BODY_TOO_LARGE")
          chunks.push(value)
        }
      }
    } finally {
      reader.releaseLock()
    }
    const merged = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }
    return {
      status: response.status,
      contentType,
      text: new TextDecoder().decode(merged),
    }
  }
  throw new NetworkPolicyError("REDIRECT_LIMIT")
}
