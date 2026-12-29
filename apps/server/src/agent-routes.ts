import {
  acceptProposalRecord,
  createAgentChatView,
  createAgentDirectory,
  createAgentMemoryStore,
  createAgentRunStore,
  createBotChangeStore,
  createModelConnectionStore,
  createTemplateBot,
  type Database,
  dismissProposalRecord,
  ensurePrimaryBot,
  getAgentProposalDto,
  getAttachmentRecord,
} from "@flockai/database"
import type { Im } from "@flockai/im"
import {
  type AgentModel,
  acceptProposalInputSchema,
  acceptProposalResultSchema,
  agentLimitsSchema,
  agentMemoryInputSchema,
  agentMemorySettingsSchema,
  agentProposalSchema,
  agentSettingsSchema,
  botTemplateListSchema,
  botTemplates,
  conversationIdSchema,
  createBotFromTemplateInputSchema,
  createBotFromTemplateResultSchema,
  dismissProposalResultSchema,
  findBotTemplate,
  isNoModelAgentModel,
  platformModelCatalogSchema,
  primaryEnsureResultSchema,
  retryAgentRunSchema,
} from "@flockai/protocol"
import type { Context, Hono, MiddlewareHandler } from "hono"
import { failure, type IdentityEnv, readJson } from "./identity-routes"

function catalog() {
  const models = platformModelCatalogSchema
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
  const { contextBytes } = agentLimitsSchema.parse(
    JSON.parse(process.env.AGENT_LIMITS ?? "{}"),
  )
  const directory = createAgentDirectory(db)
  const memory = createAgentMemoryStore(db)
  const changes = createBotChangeStore(db)
  const modelConnections = createModelConnectionStore(db)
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
  const ownerHasUsableModel = async (userId: string) => {
    if (models.some((entry) => entry.provider !== "mock")) return true
    const connections = await modelConnections.list(userId)
    return connections.some((connection) => connection.enabled)
  }
  const normalizeModel = async (
    c: Context<IdentityEnv>,
    selection: AgentModel,
  ): Promise<AgentModel | undefined> => {
    if (
      selection.provider !== "mock" &&
      "modelConnectionId" in selection &&
      selection.modelConnectionId
    ) {
      return modelConnections.canonicalizeModelForOwner(owner(c), selection)
    }
    const match = models.find(
      (entry) =>
        entry.provider === selection.provider &&
        entry.model === selection.model,
    )
    if (match) {
      if (selection.provider === "mock") return selection
      const apiProtocol =
        selection.apiProtocol ??
        (match.provider !== "mock" ? match.apiProtocol : undefined)
      return apiProtocol ? { ...selection, apiProtocol } : selection
    }
    if (isNoModelAgentModel(selection)) {
      // The placeholder is only accepted while the owner truly has no model,
      // so creating a bot without any model stays possible but never silently
      // downgrades an explicit (invalid) selection.
      if (await ownerHasUsableModel(owner(c))) return undefined
      return selection
    }
    return undefined
  }

  const settings = async (c: Context<IdentityEnv>) => {
    const input = agentSettingsSchema.safeParse(await readJson(c))
    if (!input.success) return undefined
    if (input.data.avatarAttachmentId) {
      const attachment = await getAttachmentRecord(
        db,
        input.data.avatarAttachmentId,
      )
      if (
        attachment?.state !== "ready" ||
        attachment.purpose !== "avatar" ||
        attachment.uploaderActorId !== actor(c) ||
        !attachment.mimeType?.startsWith("image/")
      )
        return undefined
    }
    const model = await normalizeModel(c, input.data.model)
    return model ? { ...input.data, model } : undefined
  }

  app.get("/api/v1/agent-templates", identity, (c) =>
    c.json(botTemplateListSchema.parse({ items: botTemplates })),
  )

  app.post("/api/v1/agent-templates/from-template", ...write, async (c) => {
    const parsed = createBotFromTemplateInputSchema.safeParse(await readJson(c))
    if (!parsed.success)
      return failure(c, "INVALID_INPUT", "Invalid template request", 400)
    const template = findBotTemplate(parsed.data.templateId)
    if (!template)
      return failure(c, "TEMPLATE_NOT_FOUND", "Template not found", 404)
    if (parsed.data.version !== template.version)
      return failure(
        c,
        "TEMPLATE_VERSION_CHANGED",
        "Template version changed",
        409,
      )
    const model = await normalizeModel(c, parsed.data.model)
    if (!model)
      return failure(c, "INVALID_INPUT", "Model is not available", 400)
    const result = await createTemplateBot(db, {
      ownerUserId: owner(c),
      ownerActorId: actor(c),
      template,
      ...(parsed.data.name ? { name: parsed.data.name } : {}),
      model,
    })
    if (result.status === "limit")
      return failure(c, "AGENT_LIMIT", "Agent limit reached", 409)
    const agent = await directory.get(owner(c), result.agentId)
    if (!agent)
      return failure(c, "AGENT_RESOURCE_NOT_FOUND", "Agent missing", 404)
    return c.json(
      createBotFromTemplateResultSchema.parse({
        agent,
        conversationId: result.conversationId,
        created: result.created,
      }),
      result.created ? 201 : 200,
    )
  })

  app.post("/api/v1/agents/primary/ensure", ...write, async (c) => {
    const userId = owner(c)
    const connections = await modelConnections.list(userId)
    const firstConn = connections.find((conn) => conn.enabled)
    let model: AgentModel = { provider: "mock", model: "local" }
    if (firstConn) {
      const normalized = await normalizeModel(c, {
        provider: firstConn.provider,
        model: firstConn.defaultModel,
        modelConnectionId: firstConn.id,
        apiProtocol: firstConn.apiProtocol,
      })
      if (normalized) model = normalized
    } else if (models[0]) {
      const firstCatalog = models[0]
      const normalized = await normalizeModel(c, {
        provider: firstCatalog.provider,
        model: firstCatalog.model,
        ...("apiProtocol" in firstCatalog && firstCatalog.apiProtocol
          ? { apiProtocol: firstCatalog.apiProtocol }
          : {}),
      } as AgentModel)
      if (normalized) model = normalized
    }
    const result = await ensurePrimaryBot(db, {
      ownerUserId: userId,
      ownerActorId: actor(c),
      model,
    })
    if (result.status === "limit")
      return failure(c, "AGENT_LIMIT", "Agent limit reached", 409)
    const agent = await directory.get(userId, result.agentId)
    if (!agent) return missing(c)
    return c.json(
      primaryEnsureResultSchema.parse({
        agent,
        conversationId: result.conversationId,
        created: result.created,
      }),
      result.created ? 201 : 200,
    )
  })
  app.get("/api/v1/agents", identity, async (c) => {
    const ownerId = owner(c)
    const publicModels = models.map((entry) => {
      if (entry.provider === "mock") return entry
      const { baseUrl: _baseUrl, ...rest } = entry
      return rest
    })
    return c.json({
      items: await directory.list(ownerId),
      models: publicModels,
      contextBytes,
      connections: await modelConnections.list(ownerId),
    })
  })
  app.post("/api/v1/agents", ...write, async (c) => {
    const input = await settings(c)
    if (!input) return invalid(c)
    const agent = await directory.create(owner(c), input)
    return agent
      ? c.json(agent, 201)
      : failure(c, "AGENT_LIMIT", "Agent limit reached", 409)
  })
  app.get("/api/v1/agents/:id/memory", identity, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    const result = await memory.list(owner(c), key.data)
    return result ? c.json(result) : missing(c)
  })
  app.patch("/api/v1/agents/:id/memory", ...write, async (c) => {
    const key = id(c)
    const input = agentMemorySettingsSchema.safeParse(await readJson(c))
    if (!key.success || !input.success) return invalid(c)
    return (await memory.setEnabled(owner(c), key.data, input.data.enabled))
      ? c.json({ ok: true })
      : missing(c)
  })
  app.post("/api/v1/agents/:id/memory/notes", ...write, async (c) => {
    const key = id(c)
    const input = agentMemoryInputSchema.safeParse(await readJson(c))
    if (!key.success || !input.success) return invalid(c)
    const result = await memory.create(owner(c), key.data, input.data.text)
    if (result.status === "missing") return missing(c)
    if (result.status === "limit")
      return failure(c, "AGENT_MEMORY_LIMIT", "Memory note limit reached", 409)
    return c.json(result.note, 201)
  })
  app.patch("/api/v1/agents/:id/memory/notes/:noteId", ...write, async (c) => {
    const key = id(c)
    const note = conversationIdSchema.safeParse(c.req.param("noteId"))
    const input = agentMemoryInputSchema.safeParse(await readJson(c))
    if (!key.success || !note.success || !input.success) return invalid(c)
    const result = await memory.update(
      owner(c),
      key.data,
      note.data,
      input.data.text,
    )
    return result ? c.json(result) : missing(c)
  })
  app.delete("/api/v1/agents/:id/memory/notes/:noteId", ...write, async (c) => {
    const key = id(c)
    const note = conversationIdSchema.safeParse(c.req.param("noteId"))
    if (!key.success || !note.success) return invalid(c)
    return (await memory.remove(owner(c), key.data, note.data))
      ? c.json({ ok: true })
      : missing(c)
  })
  app.get("/api/v1/agents/:id/change-proposals", identity, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    const result = await changes.list(owner(c), key.data)
    return result ? c.json(result) : missing(c)
  })
  app.post(
    "/api/v1/agents/:id/change-proposals/:proposalId/:action",
    ...write,
    async (c) => {
      const key = id(c)
      const proposal = conversationIdSchema.safeParse(c.req.param("proposalId"))
      const action = c.req.param("action")
      if (
        !key.success ||
        !proposal.success ||
        !["accept", "dismiss"].includes(action)
      )
        return invalid(c)
      const result = await changes.decide(
        owner(c),
        key.data,
        proposal.data,
        action === "accept",
      )
      if (result === "missing") return missing(c)
      if (result !== "ok")
        return failure(
          c,
          "BOT_CHANGE_CONFLICT",
          "Proposal no longer applicable",
          409,
        )
      return c.json({ ok: true })
    },
  )
  app.get("/api/v1/agents/:id/persona-history", identity, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    const result = await changes.history(owner(c), key.data)
    return result ? c.json(result) : missing(c)
  })
  app.post(
    "/api/v1/agents/:id/persona-history/:versionId/rollback",
    ...write,
    async (c) => {
      const key = id(c)
      const version = conversationIdSchema.safeParse(c.req.param("versionId"))
      if (!key.success || !version.success) return invalid(c)
      return (await changes.rollback(owner(c), key.data, version.data))
        ? c.json({ ok: true })
        : missing(c)
    },
  )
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
  app.post("/api/v1/agents/:id/enable", ...write, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    const agent = await directory.enable(owner(c), key.data)
    return agent ? c.json(agent) : missing(c)
  })
  app.delete("/api/v1/agents/:id", ...write, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    return (await directory.archive(owner(c), key.data))
      ? c.json({ ok: true })
      : missing(c)
  })
  app.get("/api/v1/agent-proposals/:id", identity, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    const proposal = await getAgentProposalDto(db, key.data)
    if (!proposal || proposal.ownerId !== owner(c))
      return failure(c, "AGENT_PROPOSAL_NOT_FOUND", "Proposal not found", 404)
    return c.json(agentProposalSchema.parse(proposal))
  })
  app.post("/api/v1/agent-proposals/:id/accept", ...write, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    const rawBody = await readJson(c)
    const parsedBody =
      rawBody === undefined || rawBody === null
        ? { success: true as const, data: {} }
        : acceptProposalInputSchema.safeParse(rawBody)
    if (!parsedBody.success) return invalid(c)
    const result = await acceptProposalRecord(
      db,
      key.data,
      owner(c),
      models,
      parsedBody.data.toolNames,
    )
    if (result.status === "missing")
      return failure(c, "AGENT_PROPOSAL_NOT_FOUND", "Proposal not found", 404)
    if (result.status === "expired")
      return failure(c, "PROPOSAL_EXPIRED", "Proposal has expired", 409)
    if (result.status === "closed")
      return failure(
        c,
        "PROPOSAL_NOT_PENDING",
        "Proposal is no longer pending",
        409,
      )
    if (result.status === "rejected")
      return result.code === "AGENT_LIMIT"
        ? failure(c, "AGENT_LIMIT", "Agent limit reached", 409)
        : failure(c, result.code, "Proposal content is not valid", 400)
    const agent = await directory.get(owner(c), result.agentId)
    const proposal = await getAgentProposalDto(db, result.proposalId)
    if (!agent || !proposal) return missing(c)
    const conv = await im.startDirect(actor(c), agent.actorId)
    if (!conv) return missing(c)
    return c.json(
      acceptProposalResultSchema.parse({
        proposal,
        agent,
        conversationId: conv.id,
        created: result.created,
      }),
    )
  })
  app.post("/api/v1/agent-proposals/:id/dismiss", ...write, async (c) => {
    const key = id(c)
    if (!key.success) return invalid(c)
    const result = await dismissProposalRecord(db, key.data, owner(c))
    if (result.status === "missing")
      return failure(c, "AGENT_PROPOSAL_NOT_FOUND", "Proposal not found", 404)
    if (result.status === "already-accepted")
      return failure(
        c,
        "PROPOSAL_ALREADY_ACCEPTED",
        "Proposal is already accepted",
        409,
      )
    const proposal = await getAgentProposalDto(db, result.proposalId)
    if (!proposal) return missing(c)
    return c.json(dismissProposalResultSchema.parse({ proposal }))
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
