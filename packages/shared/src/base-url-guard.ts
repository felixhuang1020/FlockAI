import { lookup } from "node:dns/promises"
import { isIP } from "node:net"

export class BaseUrlGuardError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

const alwaysBlockedHosts = new Set([
  "metadata.google.internal",
  "metadata",
  "instance-data",
  "metadata.google",
])

function stripMappedIpv6(ip: string): string {
  const lower = ip.toLowerCase()
  return lower.startsWith("::ffff:") ? lower.slice(7) : lower
}

export function isMetadataIp(ipRaw: string): boolean {
  const ip = stripMappedIpv6(ipRaw)
  if (isIP(ip) === 4) return ip.startsWith("169.254.")
  return ip === "fd00:ec2::254"
}

export function isPrivateOrLocalIp(ipRaw: string): boolean {
  const ip = stripMappedIpv6(ipRaw)
  const version = isIP(ip)
  if (version === 4) {
    const parts = ip.split(".").map(Number)
    const a = parts[0] ?? -1
    const b = parts[1] ?? -1
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 192 && b === 0)
    )
  }
  if (version === 6) {
    const lower = ip.toLowerCase()
    return (
      lower === "::" ||
      lower === "::1" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      /^fe[89ab]/.test(lower)
    )
  }
  return true
}

export function assertBaseUrlStaticRules(
  raw: string,
  allowPrivate: boolean,
): string {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new BaseUrlGuardError("MODEL_BASE_URL_FORBIDDEN")
  }
  if (url.protocol !== "https:" && !(allowPrivate && url.protocol === "http:"))
    throw new BaseUrlGuardError("MODEL_BASE_URL_FORBIDDEN")
  if (url.username || url.password || url.search || url.hash)
    throw new BaseUrlGuardError("MODEL_BASE_URL_FORBIDDEN")
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (alwaysBlockedHosts.has(hostname))
    throw new BaseUrlGuardError("MODEL_BASE_URL_FORBIDDEN")
  url.pathname = url.pathname.replace(/\/+$/, "")
  return url.toString().replace(/\/+$/, "")
}

export async function validateModelBaseUrl(
  raw: string,
  options: { allowPrivate: boolean },
): Promise<string> {
  const normalized = assertBaseUrlStaticRules(raw, options.allowPrivate)
  const hostname = new URL(normalized).hostname
  const cleanHost = hostname.toLowerCase().replace(/^\[|\]$/g, "")
  const ips = isIP(cleanHost)
    ? [cleanHost]
    : await (async () => {
        try {
          const records = await lookup(cleanHost, { all: true, verbatim: true })
          if (!records.length) throw new Error("empty dns")
          return records.map((entry) => entry.address)
        } catch {
          throw new BaseUrlGuardError("MODEL_ENDPOINT_UNREACHABLE")
        }
      })()
  for (const ip of ips) {
    if (isMetadataIp(ip) || (!options.allowPrivate && isPrivateOrLocalIp(ip)))
      throw new BaseUrlGuardError("MODEL_BASE_URL_FORBIDDEN")
  }
  return normalized
}

/** Fetch wrapper forbidding cross-origin redirects that could bounce to internal hosts. */
export const guardedFetch = (
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> => fetch(input, { ...init, redirect: "error" })
