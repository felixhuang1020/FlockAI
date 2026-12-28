import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { openDatabase, openReadinessProbe } from "@flockai/database"
import { meSchema } from "@flockai/protocol"
import { SQL } from "bun"
import { createApp } from "../../apps/server/src/app"
import { testDatabaseUrl } from "../test-database"

const origin = "http://127.0.0.1:3300"
const secret = "isolated-integration-secret-only-never-use-in-production"
const password = "Test password 1"
const dbUrl = testDatabaseUrl()
const { db, close } = openDatabase(dbUrl)
const sql = new SQL(dbUrl)
const readiness = openReadinessProbe(dbUrl)
const app = createApp(origin, readiness.check, {
  auth: createAuth(db, origin, secret),
  db,
})

afterAll(async () => {
  await Promise.all([close(), sql.close(), readiness.close()])
})

function client(appOrigin = origin, target = app) {
  return (
    path: string,
    options: {
      body?: object
      cookie?: string
      method?: string
      origin?: string
      ip?: string
    } = {},
  ) => {
    const headers = new Headers({ Origin: options.origin ?? appOrigin })
    if (options.body) headers.set("Content-Type", "application/json")
    if (options.cookie) headers.set("Cookie", options.cookie)
    if (options.ip) headers.set("X-Forwarded-For", options.ip)
    return target.request(
      new Request(new URL(path, appOrigin), {
        method: options.method ?? (options.body ? "POST" : "GET"),
        body: options.body ? JSON.stringify(options.body) : undefined,
        headers,
      }),
    )
  }
}

const request = client()
const freshEmail = () => `${crypto.randomUUID()}@example.test`

function cookieFrom(response: Response) {
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.includes("session_token="))
  if (!cookie) throw new Error("No session cookie was issued")
  return cookie.split(";")[0] ?? ""
}

async function signup(email = freshEmail(), name = "Alice") {
  const response = await request("/api/auth/sign-up/email", {
    body: { email, name, password },
  })
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ status: "ok" })
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  return cookieFrom(response)
}

describe("M1 identity with PostgreSQL", () => {
  test("readiness requires the migrated schema", async () => {
    expect((await request("/api/v1/healthz")).status).toBe(200)
    expect((await request("/api/v1/readyz")).status).toBe(200)
  })

  test("registers independent users, binds an actor once and updates only the caller", async () => {
    const email = freshEmail()
    const a = await signup(email.toUpperCase(), " Alice ")
    const b = await signup(freshEmail(), "Bob")
    const me = async (cookie: string) =>
      meSchema.parse(await (await request("/api/v1/me", { cookie })).json())
    const simultaneous = await Promise.all(
      Array.from({ length: 8 }, () => me(a)),
    )
    const alice = simultaneous[0]
    if (!alice) throw new Error("No user response")
    expect(new Set(simultaneous.map((item) => item.actor.id)).size).toBe(1)
    expect(alice.user.email).toBe(email)
    expect(alice.actor.type).toBe("human")

    const bob = await me(b)
    expect(bob.user.id).not.toBe(alice.user.id)
    expect(bob.actor.id).not.toBe(alice.actor.id)

    const forged = await request("/api/v1/me", {
      method: "PATCH",
      cookie: a,
      body: {
        name: "Forged",
        actorId: bob.actor.id,
        userId: bob.user.id,
        role: "admin",
      },
    })
    expect(forged.status).toBe(400)

    const updated = await request("/api/v1/me", {
      method: "PATCH",
      cookie: a,
      body: { name: "Alice edited" },
    })
    expect(updated.status).toBe(200)
    expect(await updated.json()).toEqual({
      user: { ...alice.user, name: "Alice edited" },
      actor: alice.actor,
    })
    expect((await me(a)).user.name).toBe("Alice edited")
    expect((await me(b)).user.name).toBe("Bob")

    const stored =
      await sql`select password from flockai.accounts where user_id = ${alice.user.id}`
    expect(typeof stored[0]?.password).toBe("string")
    expect(stored[0]?.password).not.toBe(password)
  })

  test("rejects bad credentials and checks logout, expiry and replay", async () => {
    const email = freshEmail()
    const old = await signup(email)
    const failed = await request("/api/auth/sign-in/email", {
      body: { email, password: "Incorrect password" },
    })
    expect(failed.status).toBe(401)
    expect(await failed.json()).toMatchObject({ code: "INVALID_CREDENTIALS" })
    expect(await request("/api/v1/me")).toHaveProperty("status", 401)

    const login = await request("/api/auth/sign-in/email", {
      body: { email, password },
    })
    expect(login.status).toBe(200)
    const active = cookieFrom(login)
    const me = meSchema.parse(
      await (await request("/api/v1/me", { cookie: active })).json(),
    )
    expect(me.user.email).toBe(email)
    expect(
      await request("/api/auth/sign-out", { method: "POST", cookie: active }),
    ).toHaveProperty("status", 200)
    expect(await request("/api/v1/me", { cookie: active })).toHaveProperty(
      "status",
      401,
    )
    expect(await request("/api/v1/me", { cookie: old })).toHaveProperty(
      "status",
      200,
    )

    await sql`update flockai.sessions set expires_at = now() - interval '1 second' where user_id = ${me.user.id}`
    expect(await request("/api/v1/me", { cookie: old })).toHaveProperty(
      "status",
      401,
    )
  })

  test("rejects untrusted origins, unsupported account routes, and invalid bodies", async () => {
    const cookie = await signup()
    const untrusted = "https://untrusted.example"
    const response = await request("/api/v1/me", {
      method: "PATCH",
      cookie,
      origin: untrusted,
      body: { name: "Cross-site" },
    })
    expect(response.status).toBe(403)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull()
    expect(
      await request("/api/auth/sign-in/email", {
        origin: untrusted,
        body: { email: freshEmail(), password },
      }),
    ).toHaveProperty("status", 403)
    expect(
      await request("/api/auth/sign-out", {
        method: "POST",
        origin: untrusted,
        cookie,
      }),
    ).toHaveProperty("status", 403)
    expect(
      await request("/api/auth/update-user", {
        cookie,
        body: { name: "Bypass" },
      }),
    ).toHaveProperty("status", 404)
    expect(await request("/api/auth/get-session", { cookie })).toHaveProperty(
      "status",
      404,
    )
    expect(
      await request("/api/v1/me", {
        method: "PATCH",
        cookie,
        body: { name: "x".repeat(81) },
      }),
    ).toHaveProperty("status", 400)
    expect(
      await request("/api/auth/sign-up/email", {
        body: { email: freshEmail(), name: "  ", password },
      }),
    ).toHaveProperty("status", 400)
    expect(
      await request("/api/auth/sign-up/email", {
        body: { email: freshEmail(), name: "x".repeat(9_000), password },
      }),
    ).toHaveProperty("status", 413)
    const read = await request("/api/v1/me", { cookie, origin: untrusted })
    expect(read.headers.get("Access-Control-Allow-Origin")).toBeNull()
    expect(read.headers.get("Access-Control-Allow-Credentials")).toBeNull()
  })

  test("sets HTTPS session cookie attributes without disclosing a JSON token", async () => {
    const secureOrigin = "https://flockai.example.test"
    const secureApp = createApp(secureOrigin, readiness.check, {
      auth: createAuth(db, secureOrigin, secret),
      db,
    })
    const response = await client(secureOrigin, secureApp)(
      "/api/auth/sign-up/email",
      {
        body: { name: "Secure User", email: freshEmail(), password },
      },
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: "ok" })
    const cookie = response.headers.getSetCookie().join("\n")
    expect(cookie).toMatch(/;\s*HttpOnly/i)
    expect(cookie).toMatch(/;\s*Secure/i)
    expect(cookie).toMatch(/;\s*SameSite=Lax/i)
  })

  test("rate-limits authentication regardless of client-supplied forwarding headers", async () => {
    const limitedApp = createApp(origin, readiness.check, {
      auth: createAuth(db, origin, secret),
      db,
    })
    const limited = client(origin, limitedApp)
    const email = freshEmail()
    // Better Auth shares its in-memory buckets across instances in the same process.
    const responses = []
    for (let attempt = 1; attempt <= 21; attempt++) {
      const response = await limited("/api/auth/sign-in/email", {
        ip: `192.0.2.${attempt}`,
        body: { email, password },
      })
      responses.push(response.status)
      if (response.status === 429) {
        expect(await response.json()).toMatchObject({ code: "RATE_LIMITED" })
        break
      }
    }
    expect(responses[0]).toBe(401)
    expect(responses.at(-1)).toBe(429)
  }, 20_000)
})
