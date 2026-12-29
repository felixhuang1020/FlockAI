export type ClientKind = "desktop" | "mobile"
export type BrowserKey = "chrome" | "safari" | "firefox" | "edge" | "other"
export type OsKey = "mac" | "windows" | "linux" | "android" | "ios" | "other"

export function describeUserAgent(ua: string | null | undefined): {
  clientKind: ClientKind
  browserKey: BrowserKey
  osKey: OsKey
} {
  const value = ua ?? ""
  const lower = value.toLowerCase()
  const mobile =
    /mobile|iphone|ipod|android.*mobile/.test(lower) ||
    (/android/.test(lower) && !/tablet/.test(lower))
  const osKey: OsKey = /iphone|ipad|ipod/.test(lower)
    ? "ios"
    : /android/.test(lower)
      ? "android"
      : /mac os x|macintosh/.test(lower)
        ? "mac"
        : /windows/.test(lower)
          ? "windows"
          : /linux/.test(lower)
            ? "linux"
            : "other"
  const browserKey: BrowserKey = /edg\//.test(lower)
    ? "edge"
    : /firefox\//.test(lower)
      ? "firefox"
      : /chrome\/|crios\//.test(lower)
        ? "chrome"
        : /safari\//.test(lower) && !/chrome\/|chromium/.test(lower)
          ? "safari"
          : "other"
  return { clientKind: mobile ? "mobile" : "desktop", browserKey, osKey }
}
