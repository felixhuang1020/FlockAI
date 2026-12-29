import { apiErrorSchema } from "@flockai/protocol"
import { withDeadline } from "@flockai/shared"
import { zhCN } from "@/lib/i18n/zh-cn"

function errorMap(): Record<string, string> {
  return {
    INVALID_CREDENTIALS: zhCN.auth.errorInvalidCredentials,
    AUTH_REQUEST_REJECTED: zhCN.auth.errorAuthRejected,
    RATE_LIMITED: zhCN.auth.errorRateLimited,
    INVALID_INPUT: zhCN.auth.errorInvalidInput,
    UNAUTHENTICATED: zhCN.auth.errorUnauthenticated,
  }
}

export async function writeAccount(
  path: string,
  method: "POST" | "PATCH",
  body?: object,
) {
  return withDeadline(8_000, async (signal) => {
    const response = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal,
    })
    if (response.ok) return { ok: true } as const

    const parsed = apiErrorSchema.safeParse(
      await response.json().catch(() => null),
    )
    const code = parsed.success ? parsed.data.code : ""
    return {
      ok: false,
      message: errorMap()[code] ?? zhCN.auth.errorGeneric,
    } as const
  })
}
