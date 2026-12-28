import {
  createAgentChatView,
  createAgentDirectory,
  createAgentRunStore,
  type Database,
} from "@flockai/database"
import type { Im } from "@flockai/im"
import {
  agentModelSchema,
  agentSettingsSchema,
  conversationIdSchema,
  retryAgentRunSchema,
} from "@flockai/protocol"
import type { Context, Hono, MiddlewareHandler } from "hono"
import { z } from "zod"
import { failure, type IdentityEnv, readJson } from "./identity-routes"

function catalog() {
  const models = z
    .array(agentModelSchema)
    .max(32)
    .parse(JSON.parse(process.env.AGENT_MODELS ?? "[]"))
  return models.filter(
    ({ provider }) => provider !== "mock" || process.env.NODE_ENV === "test",
  )
}

export function mountAgentRoutes(
  app: Hono<IdentityEnv>,
  db: Database,
  im: Im,
  identity: MiddlewareHandler<IdentityEnv>,
  write: readonly [
    MiddlewareHandler<IdentityEnv>,
    MiddlewareHandler<IdentityEnv>,
    MiddlewareHandler<IdentityEnv>,
    MiddlewareHandler<IdentityEnv>,
  ],
) {
  const models = catalog()
  const directory = createAgentDirectory(db)
  const runs = createAgentRunStore(db)
  const views = createAgentChatView(db)
  const owner = (c: Context<IdentityEnv>) => c.get("identity").user.id
  const actor = (c: Context<IdentityEnv>) => c.get("identity").actor.id
  const id = (c: Context<IdentityEnv>) =>
    conversationIdSchema.safeParse(c.req.param("id"))
  const invalid = (c: Context<IdentityEnv>) =>
    failure(c, "INVALID_INPUT", "Invalid Agent request", 400)
  const missing = (c: Context<IdentityEnv>) =>
    failure(c, "AGENT_RESOURCE_NOT_FOUND", "Agent resource not found", 404)
  const settings = async (c: Context<IdentityEnv>) => {
    const input = agentSettingsSchema.safeParse(await readJson(c))
    if (!input.success) return undefined
    const { provider, model } = input.data.model
    return models.some(
      (entry) => entry.provider === provider && entry.model === model,
    )
      ? input.data
      : undefined
  }

  app.get("/api/v1/agents", identity, async (c) =>
    c.json({ items: await directory.list(owner(c)), models }),
  )
  app.post("/api/v1/agents", ...write, async (c) => {
    const input = await settings(c)
    if (!input) return invalid(c)
    const agent = await directory.create(owner(c), input)
    return agent
      ? c.json(agent, 201)
      : failure(c, "AGENT_LIMIT", "Agent limit reached", 409)
  })
  app.get("/api/v1/agents/:id", identity, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    const agent = await directory.get(owner(c), key.data)
    return agent ? c.json(agent) : missing(c)
  })
  app.patch("/api/v1/agents/:id", ...write, async (c) => {
    const key = id(c)
    const input = await settings(c)
    if (!key.success || !input) return invalid(c)
    const agent = await directory.update(owner(c), key.data, input)
    return agent ? c.json(agent) : missing(c)
  })
  app.delete("/api/v1/agents/:id", ...write, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    return (await directory.archive(owner(c), key.data))
      ? c.json({ ok: true })
      : missing(c)
  })
  app.get("/api/v1/conversations/:id/agent-runs", identity, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    if (!(await im.isMember(key.data, actor(c)))) return missing(c)
    return c.json({ items: await views.list(actor(c), key.data) })
  })
  app.get("/api/v1/agent-runs/:id", identity, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    const run = await views.get(actor(c), key.data)
    return run ? c.json(run) : missing(c)
  })
  app.get("/api/v1/agent-runs/:id/audit", identity, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    const audit = await views.audit(actor(c), owner(c), key.data)
    return audit ? c.json(audit) : missing(c)
  })
  app.post("/api/v1/agent-runs/:id/cancel", ...write, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    if (!(await views.get(actor(c), key.data))) return missing(c)
    if (!(await runs.cancel(key.data, actor(c), { viewerUserId: owner(c) })))
      return failure(c, "AGENT_RUN_CONFLICT", "Run cannot be cancelled", 409)
    return c.json({ ok: true })
  })
  app.post("/api/v1/agent-runs/:id/retry", ...write, async (c) => {
    const key = id(c)
    const raw = await readJson(c)
    const parsed =
      raw === undefined || raw === null
        ? { success: true as const, data: {} }
        : retryAgentRunSchema.safeParse(raw)
    if (!key.success || !parsed.success) return invalid(c)
    if (!(await views.get(actor(c), key.data))) return missing(c)
    const run = await runs.retry(key.data, actor(c), {
      viewerUserId: owner(c),
      confirmedTools: parsed.data.confirmedTools,
    })
    if (!run)
      return failure(c, "AGENT_RUN_CONFLICT", "Run cannot be retried", 409)
    const next = await views.get(actor(c), run.id)
    return next ? c.json(next) : missing(c)
  })
}
