import { apiErrorSchema } from "@flockai/protocol"
import { withDeadline } from "@flockai/shared"

const errors: Readonly<Record<string, string>> = {
  INVALID_CREDENTIALS: "邮箱或密码错误。",
  AUTH_REQUEST_REJECTED: "无法完成请求。请核对资料，或尝试登录。",
  RATE_LIMITED: "尝试次数过多，请稍后再试。",
  INVALID_INPUT: "请检查填写内容后重试。",
  UNAUTHENTICATED: "登录已失效，请重新登录。",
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
      message: errors[code] ?? "账户服务暂时不可用，请稍后重试。",
    } as const
  })
}
