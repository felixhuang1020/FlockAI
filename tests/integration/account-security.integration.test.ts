import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { openDatabase } from "@flockai/database"
import { createIm } from "@flockai/im"
import { authPath, sessionListResponseSchema } from "@flockai/protocol"
import { SQL } from "bun"
import { createApp } from "../../apps/server/src/app"
import { readImConfig } from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const url = testDatabaseUrl()
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const auth = createAuth(
  db,
  origin,
  "ms6-06-security-integration-secret-0123456789abcdef",
  { windowSeconds: 60, signUp: 5000, signIn: 5000 },
  {
    "/change-password": { window: 60, max: 5000 },
    "/revoke-session": { window: 60, max: 5000 },
    "/revoke-other-sessions": { window: 60, max: 5000 },
    "/list-sessions": { window: 60, max: 5000 },
  },
)
const im = createIm(db)
const limits = readImConfig({
  IM_WRITES_PER_MINUTE: "5000",
  IM_RECALL_WINDOW_HOURS: "72",
})
const realtime = createRealtime({ auth, db, im, appOrigin: origin, limits })
const app = createApp(
  origin,
  async () => {},
  { auth, db },
  { im, realtime, limits },
)

afterAll(async () => {
  realtime.stop()
  await Promise.all([close(), sql.close()])
})

function call(
  method: string,
  path: string,
  cookie?: string,
  body?: object,
  reqOrigin: string | null = origin,
  userAgent = "Mozilla/5.0 (Macintosh) Chrome/130.0.0.0",
) {
  const headers = new Headers({ "User-Agent": userAgent })
  if (reqOrigin !== null) headers.set("Origin", reqOrigin)
  if (cookie) headers.set("Cookie", cookie)
  if (body) headers.set("Content-Type", "application/json")
  return app.request(
    new Request(new URL(path, origin), {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
  )
}

function cookieFrom(res: Response): string {
  const cookie = res.headers
    .getSetCookie()
    .find((value) => value.includes("session_token="))
    ?.split(";")[0]
  if (!cookie) throw new Error("Expected session cookie")
  return cookie
}

async function createAccount(
  name: string,
  password = "InitialPass123!",
  userAgent?: string,
) {
  const email = `${crypto.randomUUID()}@example.test`
  const signed = await auth.api.signUpEmail({
    body: { name, email, password },
    asResponse: true,
  })
  expect(signed.status).toBe(200)
  const cookie = cookieFrom(signed)
  return { email, password, cookie, userAgent }
}

async function signIn(
  email: string,
  password: string,
  ua = "Chrome/130.0.0.0",
) {
  const res = await call(
    "POST",
    `${authPath}/sign-in/email`,
    undefined,
    { email, password },
    origin,
    ua,
  )
  return {
    status: res.status,
    cookie: res.status === 200 ? cookieFrom(res) : "",
    res,
  }
}

async function meStatus(cookie: string) {
  return (await call("GET", "/api/v1/me", cookie)).status
}

async function sessionTokensFor(userId: string): Promise<string[]> {
  const rows = await sql`
    select token from "flockai"."sessions" where user_id = ${userId}
  `
  return rows.map((row: { token: string }) => row.token)
}

async function listSessionsRaw(cookie: string) {
  const res = await call("GET", "/api/v1/me/security/sessions", cookie)
  const text = await res.text()
  return {
    status: res.status,
    text,
    body: sessionListResponseSchema.parse(JSON.parse(text)),
  }
}

describe("MS6-06 account security endpoints", () => {
  test("session list never exposes tokens; revoke by id enforces ownership and immediate session invalidation", async () => {
    const alice = await createAccount("SecurityAlice")
    const second = await signIn(
      alice.email,
      alice.password,
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1",
    )
    expect(second.status).toBe(200)
    const bob = await createAccount("SecurityBob")

    const aliceMe = (await (
      await call("GET", "/api/v1/me", alice.cookie)
    ).json()) as { user: { id: string } }
    const bobMe = (await (
      await call("GET", "/api/v1/me", bob.cookie)
    ).json()) as { user: { id: string } }
    const aliceTokens = await sessionTokensFor(aliceMe.user.id)
    const bobTokens = await sessionTokensFor(bobMe.user.id)
    expect(aliceTokens.length).toBeGreaterThanOrEqual(2)

    const list = await listSessionsRaw(alice.cookie)
    expect(list.status).toBe(200)
    expect(list.body.items.length).toBeGreaterThanOrEqual(2)
    expect(list.body.items.filter((s) => s.current)).toHaveLength(1)
    for (const t of [...aliceTokens, ...bobTokens])
      expect(list.text.includes(t)).toBe(false)
    for (const item of list.body.items) expect("token" in item).toBe(false)

    // Cross-user revoke is rejected as 404 and never revokes victim's session.
    const bobList = await listSessionsRaw(bob.cookie)
    const bobSessionId = bobList.body.items[0]?.id
    expect(bobSessionId).toBeTruthy()
    if (bobSessionId) {
      const idor = await call(
        "POST",
        `/api/v1/me/security/sessions/${bobSessionId}/revoke`,
        alice.cookie,
        {},
      )
      expect(idor.status).toBe(404)
      expect(((await idor.json()) as { code: string }).code).toBe(
        "SESSION_NOT_FOUND",
      )
    }
    expect(await meStatus(bob.cookie)).toBe(200)

    // Origin check blocks cross-site session revokes.
    const otherItem = list.body.items.find((s) => !s.current)
    expect(otherItem).toBeDefined()
    if (otherItem) {
      const badOrigin = await call(
        "POST",
        `/api/v1/me/security/sessions/${otherItem.id}/revoke`,
        alice.cookie,
        {},
        "https://evil.example.com",
      )
      expect(badOrigin.status).toBe(403)

      const okRevoke = await call(
        "POST",
        `/api/v1/me/security/sessions/${otherItem.id}/revoke`,
        alice.cookie,
        {},
      )
      expect(okRevoke.status).toBe(200)
      expect(await meStatus(alice.cookie)).toBe(200)
      const remaining = await listSessionsRaw(alice.cookie)
      expect(remaining.body.items.every((s) => s.id !== otherItem.id)).toBe(
        true,
      )
      // The revoked session's cookie is no longer usable.
      expect(await meStatus(second.cookie)).toBe(401)
    }
  })

  test("password change rejects wrong/short password, rotates session cookie and enforces new password", async () => {
    const user = await createAccount("PasswordAlice", "InitialPass123!")
    const second = await signIn(user.email, user.password, "Chrome/129.0.0.0")
    expect(second.status).toBe(200)

    const badCurrent = await call(
      "POST",
      "/api/v1/me/security/password",
      user.cookie,
      { currentPassword: "WrongPassword999", newPassword: "BrandNewPass456!" },
    )
    expect(badCurrent.status).toBe(400)
    expect(((await badCurrent.json()) as { code: string }).code).toBe(
      "INVALID_PASSWORD",
    )

    const shortNew = await call(
      "POST",
      "/api/v1/me/security/password",
      user.cookie,
      { currentPassword: user.password, newPassword: "short" },
    )
    expect(shortNew.status).toBe(400)

    const changed = await call(
      "POST",
      "/api/v1/me/security/password",
      user.cookie,
      {
        currentPassword: user.password,
        newPassword: "BrandNewPass456!",
        revokeOtherSessions: true,
      },
    )
    expect(changed.status).toBe(200)
    const changedBody = await changed.json()
    expect(changedBody).toEqual({ ok: true })
    expect(changed.headers.getSetCookie().length).toBeGreaterThan(0)
    const rotatedCookie = cookieFrom(changed)

    // Other sessions were revoked; new cookie works.
    expect(await meStatus(second.cookie)).toBe(401)
    expect(await meStatus(rotatedCookie)).toBe(200)

    // Old password no longer signs in; new password does.
    expect((await signIn(user.email, user.password)).status).toBe(401)
    expect((await signIn(user.email, "BrandNewPass456!")).status).toBe(200)
  })

  test("revoke-others signs out all other sessions and keeps current session valid", async () => {
    const user = await createAccount("MultiSessionUser")
    const s2 = await signIn(user.email, user.password, "Chrome/128.0.0.0")
    const s3 = await signIn(user.email, user.password, "Firefox/130.0")
    expect(s2.status).toBe(200)
    expect(s3.status).toBe(200)

    const res = await call(
      "POST",
      "/api/v1/me/security/sessions/revoke-others",
      user.cookie,
      {},
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    const after = await listSessionsRaw(user.cookie)
    expect(after.body.items).toHaveLength(1)
    expect(after.body.items[0]?.current).toBe(true)
    expect(await meStatus(s2.cookie)).toBe(401)
    expect(await meStatus(s3.cookie)).toBe(401)
    expect(await meStatus(user.cookie)).toBe(200)
  })
})
