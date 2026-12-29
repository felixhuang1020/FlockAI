import type { Auth } from "@flockai/auth"
import {
  type Database,
  ensureHumanActor,
  updateDisplayName,
} from "@flockai/database"
import {
  type ApiError,
  authPath,
  type Me,
  mePath,
  passwordChangeInputSchema,
  profileUpdateSchema,
  sessionIdParamSchema,
  sessionListResponseSchema,
  signInSchema,
  signUpSchema,
} from "@flockai/protocol"
import { describeUserAgent } from "@flockai/shared"
import type { Context, Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import { createMiddleware } from "hono/factory"

export type IdentityEnv = { Variables: { requestId: string; identity: Me } }

export function failure<E extends IdentityEnv>(
  c: Context<E>,
  code: string,
  message: string,
  status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 503,
) {
  return c.json(
    { code, message, requestId: c.get("requestId") } satisfies ApiError,
    status,
  )
}

export function fromOrigin(appOrigin: string) {
  return createMiddleware<IdentityEnv>(async (c, next) => {
    c.header("Cache-Control", "no-store")
    if (c.req.header("Origin") !== appOrigin) {
      return failure(
        c,
        "ORIGIN_NOT_ALLOWED",
        "Request origin is not allowed",
        403,
      )
    }
    await next()
  })
}

export function authenticated(auth: Auth, db: Database) {
  return createMiddleware<IdentityEnv>(async (c, next) => {
    c.header("Cache-Control", "private, no-store")
    const session = await auth.api.getSession({ headers: c.req.raw.headers })
    if (!session)
      return failure(c, "UNAUTHENTICATED", "Sign in is required", 401)
    const { id, name, email, image } = session.user
    const actor = await ensureHumanActor(db, id)
    c.set("identity", {
      user: { id, name, email, image: image ?? null },
      actor,
    })
    await next()
  })
}

export function mountIdentityRoutes(
  app: Hono<IdentityEnv>,
  {
    auth,
    db,
    appOrigin,
    onSignOut,
  }: {
    auth: Auth
    db: Database
    appOrigin: string
    onSignOut?: (sessionId: string) => void
  },
) {
  const requireOrigin = fromOrigin(appOrigin)

  const limitBody = bodyLimit({
    maxSize: 8_192,
    onError: (c) =>
      failure(c, "PAYLOAD_TOO_LARGE", "Request body is too large", 413),
  })

  const reply = async (c: Context<IdentityEnv>, request: Request) => {
    const result = await auth.handler(request)
    const headers = new Headers({ "Cache-Control": "no-store" })
    for (const cookie of result.headers.getSetCookie())
      headers.append("Set-Cookie", cookie)
    for (const name of ["Retry-After", "X-Retry-After"]) {
      const value = result.headers.get(name)
      if (value) headers.set(name, value)
    }

    // Better Auth also returns the session token in its JSON. The browser only needs the cookie.
    if (result.ok) return Response.json({ status: "ok" }, { headers })
    const [code, message, status] = authFailure(
      result.status,
      new URL(request.url).pathname,
    )
    return Response.json(
      { code, message, requestId: c.get("requestId") } satisfies ApiError,
      { status, headers },
    )
  }

  const mountCredentials = (
    path: string,
    schema: typeof signUpSchema | typeof signInSchema,
  ) => {
    app.post(`${authPath}${path}`, requireOrigin, limitBody, async (c) => {
      const input = schema.safeParse(await readJson(c))
      if (!input.success)
        return failure(c, "INVALID_INPUT", "Invalid credentials form", 400)
      const headers = new Headers(c.req.raw.headers)
      headers.delete("Content-Length")
      const request = new Request(c.req.raw, {
        headers,
        body: JSON.stringify(input.data),
      })
      return reply(c, request)
    })
  }

  mountCredentials("/sign-up/email", signUpSchema)
  mountCredentials("/sign-in/email", signInSchema)
  app.post(`${authPath}/sign-out`, requireOrigin, limitBody, async (c) => {
    const current = onSignOut
      ? await auth.api.getSession({ headers: c.req.raw.headers })
      : null
    const response = await reply(c, c.req.raw)
    if (response.ok && current) onSignOut?.(current.session.id)
    return response
  })

  const requireIdentity = authenticated(auth, db)

  app.get(mePath, requireIdentity, (c) => c.json(c.get("identity")))
  app.patch(mePath, requireOrigin, limitBody, requireIdentity, async (c) => {
    const input = profileUpdateSchema.safeParse(await readJson(c))
    if (!input.success)
      return failure(c, "INVALID_INPUT", "Invalid profile", 400)
    const identity = c.get("identity")
    const user = await updateDisplayName(db, identity.user.id, input.data.name)
    return c.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        image: identity.user.image ?? null,
      },
      actor: identity.actor,
    } satisfies Me)
  })

  // Account security: tokens stay server-side; browsers receive safe summaries only.
  function forwardedAuthHeaders(c: Context<IdentityEnv>, json = false) {
    const headers = new Headers(c.req.raw.headers)
    headers.delete("Content-Length")
    if (json) headers.set("Content-Type", "application/json")
    return headers
  }

  async function ownSessionsWithTokens(headers: Headers) {
    const [listRes, session] = await Promise.all([
      auth.handler(
        new Request(new URL(`${authPath}/list-sessions`, appOrigin), {
          method: "GET",
          headers,
        }),
      ),
      auth.api.getSession({ headers }),
    ])
    if (!listRes.ok || !session) return null
    const rows: unknown = await listRes.json()
    if (!Array.isArray(rows)) return null
    const items = rows.flatMap((row) => {
      if (!row || typeof row !== "object") return []
      const entry = row as Record<string, unknown>
      if (typeof entry.id !== "string" || typeof entry.token !== "string")
        return []
      const created = new Date(String(entry.createdAt))
      const expires = new Date(String(entry.expiresAt))
      if (Number.isNaN(created.getTime()) || Number.isNaN(expires.getTime()))
        return []
      return [
        {
          id: entry.id,
          current: entry.id === session.session.id,
          ...describeUserAgent(
            typeof entry.userAgent === "string" ? entry.userAgent : null,
          ),
          createdAt: created.toISOString(),
          expiresAt: expires.toISOString(),
          token: entry.token,
        },
      ]
    })
    items.sort((a, b) =>
      a.current === b.current
        ? b.createdAt.localeCompare(a.createdAt)
        : a.current
          ? -1
          : 1,
    )
    return { items, currentId: session.session.id }
  }

  function publicSessions(
    rows: Awaited<ReturnType<typeof ownSessionsWithTokens>>,
  ) {
    if (!rows) return null
    return sessionListResponseSchema.parse({
      items: rows.items.map(({ token: _token, ...pub }) => pub),
    })
  }

  app.get("/api/v1/me/security/sessions", requireIdentity, async (c) => {
    const rows = await ownSessionsWithTokens(c.req.raw.headers)
    const payload = publicSessions(rows)
    if (!payload)
      return failure(
        c,
        "SESSION_LIST_UNAVAILABLE",
        "Session list is temporarily unavailable",
        503,
      )
    return c.json(payload)
  })

  app.post(
    "/api/v1/me/security/password",
    requireOrigin,
    limitBody,
    requireIdentity,
    async (c) => {
      const input = passwordChangeInputSchema.safeParse(await readJson(c))
      if (!input.success)
        return failure(c, "INVALID_INPUT", "Invalid password input", 400)
      const before = input.data.revokeOtherSessions
        ? await ownSessionsWithTokens(c.req.raw.headers)
        : null
      const res = await auth.handler(
        new Request(new URL(`${authPath}/change-password`, appOrigin), {
          method: "POST",
          headers: forwardedAuthHeaders(c, true),
          body: JSON.stringify(input.data),
        }),
      )
      const headers = new Headers({ "Cache-Control": "no-store" })
      for (const cookie of res.headers.getSetCookie())
        headers.append("Set-Cookie", cookie)
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          code?: unknown
        } | null
        if (res.status === 429)
          return Response.json(
            {
              code: "RATE_LIMITED",
              message: "Too many attempts",
              requestId: c.get("requestId"),
            } satisfies ApiError,
            { status: 429, headers },
          )
        if (body?.code === "INVALID_PASSWORD")
          return Response.json(
            {
              code: "INVALID_PASSWORD",
              message: "Current password is incorrect",
              requestId: c.get("requestId"),
            } satisfies ApiError,
            { status: 400, headers },
          )
        return Response.json(
          {
            code: "PASSWORD_CHANGE_FAILED",
            message: "Password change failed",
            requestId: c.get("requestId"),
          } satisfies ApiError,
          { status: 400, headers },
        )
      }
      if (before && onSignOut) {
        for (const item of before.items) onSignOut(item.id)
      }
      // Never forward Better Auth's token-bearing JSON body.
      return Response.json({ ok: true }, { headers })
    },
  )

  app.post(
    "/api/v1/me/security/sessions/:sessionId/revoke",
    requireOrigin,
    limitBody,
    requireIdentity,
    async (c) => {
      const param = sessionIdParamSchema.safeParse(c.req.param("sessionId"))
      if (!param.success)
        return failure(c, "INVALID_INPUT", "Invalid session ID", 400)
      const rows = await ownSessionsWithTokens(c.req.raw.headers)
      if (!rows)
        return failure(
          c,
          "SESSION_LIST_UNAVAILABLE",
          "Session list is temporarily unavailable",
          503,
        )
      const target = rows.items.find((item) => item.id === param.data)
      if (!target)
        return failure(c, "SESSION_NOT_FOUND", "Session not found", 404)
      const res = await auth.handler(
        new Request(new URL(`${authPath}/revoke-session`, appOrigin), {
          method: "POST",
          headers: forwardedAuthHeaders(c, true),
          body: JSON.stringify({ token: target.token }),
        }),
      )
      if (!res.ok)
        return failure(
          c,
          "SESSION_REVOKE_FAILED",
          "Could not revoke session",
          res.status === 429 ? 429 : 403,
        )
      onSignOut?.(target.id)
      const headers = new Headers({ "Cache-Control": "no-store" })
      for (const cookie of res.headers.getSetCookie())
        headers.append("Set-Cookie", cookie)
      return Response.json(
        { ok: true, revokedCurrent: target.current },
        { headers },
      )
    },
  )

  app.post(
    "/api/v1/me/security/sessions/revoke-others",
    requireOrigin,
    limitBody,
    requireIdentity,
    async (c) => {
      const rows = await ownSessionsWithTokens(c.req.raw.headers)
      if (!rows)
        return failure(
          c,
          "SESSION_LIST_UNAVAILABLE",
          "Session list is temporarily unavailable",
          503,
        )
      const otherIds = rows.items
        .filter((item) => !item.current)
        .map((item) => item.id)
      const res = await auth.handler(
        new Request(new URL(`${authPath}/revoke-other-sessions`, appOrigin), {
          method: "POST",
          headers: forwardedAuthHeaders(c),
        }),
      )
      if (!res.ok)
        return failure(
          c,
          "SESSION_REVOKE_FAILED",
          "Could not revoke other sessions",
          res.status === 429 ? 429 : 403,
        )
      if (onSignOut) for (const id of otherIds) onSignOut(id)
      return c.json({ ok: true })
    },
  )
}

function authFailure(status: number, path: string) {
  if (status === 429)
    return ["RATE_LIMITED", "Too many authentication attempts", 429] as const
  if (status === 403)
    return ["ORIGIN_NOT_ALLOWED", "Request origin is not allowed", 403] as const
  if (status >= 500)
    return ["INTERNAL_ERROR", "Authentication unavailable", 500] as const
  if (path === `${authPath}/sign-in/email`) {
    return [
      "INVALID_CREDENTIALS",
      "Email or password is incorrect",
      401,
    ] as const
  }
  return [
    "AUTH_REQUEST_REJECTED",
    "Authentication request could not be completed",
    400,
  ] as const
}

export async function readJson(c: Context<IdentityEnv>): Promise<unknown> {
  if (
    c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase() !==
    "application/json"
  ) {
    return undefined
  }
  try {
    return await c.req.json()
  } catch {
    return undefined
  }
}
