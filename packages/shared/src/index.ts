export { extractSafeLinks, type ExtractedLink } from "./links"
export {
  describeUserAgent,
  type BrowserKey,
  type ClientKind,
  type OsKey,
} from "./user-agent"

/** Bounds the caller's wait and gives cancellable operations the same deadline. */
export async function withDeadline<T>(
  milliseconds: number,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController()

  const timeout = setTimeout(() => {
    controller.abort(new Error("Operation timed out"))
  }, milliseconds)

  const expired = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener(
      "abort",
      () => reject(controller.signal.reason),
      {
        once: true,
      },
    )
  })

  try {
    return await Promise.race([operation(controller.signal), expired])
  } finally {
    clearTimeout(timeout)
  }
}
