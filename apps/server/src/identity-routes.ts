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
  profileUpdateSchema,
  signInSchema,
  signUpSchema,
} from "@flockai/protocol"
import type { Context, Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import { createMiddleware } from "hono/factory"

export type IdentityEnv = { Variables: { requestId: string; identity: Me } }

export function failure<E extends IdentityEnv>(
  c: Context<E>,
  code: string,
  message: string,
  status: 400 | 401 | 403 | 404 | 409 | 413 | 429,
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
    const { id, name, email } = session.user
    const actor = await ensureHumanActor(db, id)
    c.set("identity", { user: { id, name, email }, actor })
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
    return c.json({ user, actor: identity.actor } satisfies Me)
  })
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
