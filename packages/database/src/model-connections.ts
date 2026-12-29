import type {
  AgentModel,
  ModelConnectionDto,
  ModelConnectionInput,
  ModelConnectionUpdate,
} from "@flockai/protocol"
import {
  decryptSecret,
  type EncryptedSecret,
  encryptSecret,
} from "@flockai/shared/server-security"
import { and, eq, sql } from "drizzle-orm"
import type { Database } from "./index"
import { agents, modelConnections, users } from "./schema"

export const modelConnectionLimitPerUser = 20

export class ModelConnectionStoreError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

const configurationJson = sql`(case when jsonb_typeof(${agents.configuration}) = 'string' then (${agents.configuration} #>> '{}')::jsonb else ${agents.configuration} end)`

function connectionRefFilter(connectionId: string) {
  return sql`${configurationJson}->'model'->>'modelConnectionId' = ${connectionId}`
}

function toDto(row: typeof modelConnections.$inferSelect): ModelConnectionDto {
  return {
    id: row.id,
    provider: row.provider,
    apiProtocol: row.apiProtocol,
    label: row.label,
    baseUrl: row.baseUrl,
    hasKey: true,
    keyLast4: row.keyLast4,
    defaultModel: row.defaultModel,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export function createModelConnectionStore(db: Database) {
  return {
    async list(ownerId: string) {
      const rows = await db
        .select()
        .from(modelConnections)
        .where(eq(modelConnections.ownerId, ownerId))
        .orderBy(modelConnections.createdAt, modelConnections.id)
      return rows.map(toDto)
    },

    async getOwned(ownerId: string, id: string) {
      const [row] = await db
        .select()
        .from(modelConnections)
        .where(
          and(
            eq(modelConnections.id, id),
            eq(modelConnections.ownerId, ownerId),
          ),
        )
      return row ? toDto(row) : undefined
    },

    async referencingAgents(ownerId: string, connectionId: string) {
      return db
        .select({ id: agents.id })
        .from(agents)
        .where(
          and(
            eq(agents.ownerId, ownerId),
            eq(agents.enabled, true),
            connectionRefFilter(connectionId),
          ),
        )
    },

    async create(
      ownerId: string,
      input: ModelConnectionInput,
      masterSecret: string,
      normalizedBaseUrl: string,
    ): Promise<
      { ok: true; item: ModelConnectionDto } | { ok: false; code: string }
    > {
      const secret = encryptSecret(input.apiKey, masterSecret)
      return db.transaction(async (tx) => {
        await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, ownerId))
          .for("no key update")
        const existing = await tx
          .select({ id: modelConnections.id })
          .from(modelConnections)
          .where(eq(modelConnections.ownerId, ownerId))
        if (existing.length >= modelConnectionLimitPerUser)
          return { ok: false as const, code: "MODEL_CONNECTION_LIMIT" }
        const [row] = await tx
          .insert(modelConnections)
          .values({
            ownerId,
            provider: input.provider,
            apiProtocol: input.apiProtocol,
            label: input.label,
            baseUrl: normalizedBaseUrl,
            keyCiphertext: secret.ciphertext,
            keyIv: secret.iv,
            keyAuthTag: secret.authTag,
            keyLast4: secret.last4,
            defaultModel: input.defaultModel,
          })
          .returning()
        if (!row) throw new Error("Model connection insert returned no row")
        return { ok: true as const, item: toDto(row) }
      })
    },

    async update(
      ownerId: string,
      id: string,
      patch: ModelConnectionUpdate,
      masterSecret: string,
      normalizedBaseUrl?: string,
    ): Promise<
      | { ok: true; item: ModelConnectionDto }
      | { ok: false; code: string }
      | undefined
    > {
      const [existing] = await db
        .select()
        .from(modelConnections)
        .where(
          and(
            eq(modelConnections.id, id),
            eq(modelConnections.ownerId, ownerId),
          ),
        )
      if (!existing) return undefined
      const nextProtocol = patch.apiProtocol ?? existing.apiProtocol
      if (
        (existing.provider === "anthropic" &&
          nextProtocol !== "anthropic-messages") ||
        (existing.provider !== "anthropic" &&
          nextProtocol === "anthropic-messages")
      )
        return { ok: false as const, code: "MODEL_UNSUPPORTED_PROTOCOL" }

      let secret: EncryptedSecret | undefined
      if (patch.apiKey !== undefined)
        secret = encryptSecret(patch.apiKey, masterSecret)

      const [row] = await db
        .update(modelConnections)
        .set({
          ...(patch.label !== undefined ? { label: patch.label } : {}),
          ...(patch.apiProtocol !== undefined
            ? { apiProtocol: patch.apiProtocol }
            : {}),
          ...(normalizedBaseUrl !== undefined
            ? { baseUrl: normalizedBaseUrl }
            : {}),
          ...(patch.defaultModel !== undefined
            ? { defaultModel: patch.defaultModel }
            : {}),
          ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
          ...(secret
            ? {
                keyCiphertext: secret.ciphertext,
                keyIv: secret.iv,
                keyAuthTag: secret.authTag,
                keyLast4: secret.last4,
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(modelConnections.id, id),
            eq(modelConnections.ownerId, ownerId),
          ),
        )
        .returning()
      return row ? { ok: true as const, item: toDto(row) } : undefined
    },

    async remove(ownerId: string, id: string) {
      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ id: modelConnections.id })
          .from(modelConnections)
          .where(
            and(
              eq(modelConnections.id, id),
              eq(modelConnections.ownerId, ownerId),
            ),
          )
          .for("update")
        if (!existing) return undefined
        const refs = await tx
          .select({ id: agents.id })
          .from(agents)
          .where(
            and(
              eq(agents.ownerId, ownerId),
              eq(agents.enabled, true),
              connectionRefFilter(id),
            ),
          )
          .limit(1)
        if (refs.length)
          return { ok: false as const, code: "MODEL_CONNECTION_IN_USE" }
        await tx
          .delete(modelConnections)
          .where(
            and(
              eq(modelConnections.id, id),
              eq(modelConnections.ownerId, ownerId),
            ),
          )
        return { ok: true as const }
      })
    },

    /** Server-authoritative canonical model snapshot; never trusts client protocol/provider for a connection. */
    async canonicalizeModelForOwner(
      ownerId: string,
      model: AgentModel,
    ): Promise<AgentModel | undefined> {
      if (model.provider === "mock" || !model.modelConnectionId) return model
      const [row] = await db
        .select()
        .from(modelConnections)
        .where(
          and(
            eq(modelConnections.id, model.modelConnectionId),
            eq(modelConnections.ownerId, ownerId),
            eq(modelConnections.enabled, true),
          ),
        )
      if (!row) return undefined
      return {
        provider: row.provider,
        model: model.model,
        modelConnectionId: row.id,
        apiProtocol: row.apiProtocol,
      }
    },

    async decryptKeyForOwner(
      ownerId: string,
      connectionId: string,
      masterSecret?: string,
    ): Promise<string> {
      const [row] = await db
        .select()
        .from(modelConnections)
        .where(
          and(
            eq(modelConnections.id, connectionId),
            eq(modelConnections.ownerId, ownerId),
          ),
        )
      if (!row)
        throw new ModelConnectionStoreError("MODEL_CONNECTION_NOT_FOUND")
      try {
        return decryptSecret(
          {
            ciphertext: row.keyCiphertext,
            iv: row.keyIv,
            authTag: row.keyAuthTag,
          },
          masterSecret ?? "",
        )
      } catch {
        throw new ModelConnectionStoreError("MODEL_CONNECTION_UNAVAILABLE")
      }
    },

    /** Decrypts only when connection exists, belongs to the agent's owner and is enabled. */
    async loadDecryptedForAgent(
      agentId: string,
      connectionId: string,
      masterSecret?: string,
    ) {
      const [row] = await db
        .select({
          connection: modelConnections,
          agentOwnerId: agents.ownerId,
        })
        .from(modelConnections)
        .innerJoin(agents, eq(agents.id, agentId))
        .where(eq(modelConnections.id, connectionId))
      if (
        !row ||
        row.connection.ownerId !== row.agentOwnerId ||
        !row.connection.enabled
      )
        throw new ModelConnectionStoreError("MODEL_CONNECTION_UNAVAILABLE")
      try {
        const apiKey = decryptSecret(
          {
            ciphertext: row.connection.keyCiphertext,
            iv: row.connection.keyIv,
            authTag: row.connection.keyAuthTag,
          },
          masterSecret ?? "",
        )
        return {
          apiKey,
          baseUrl: row.connection.baseUrl,
          provider: row.connection.provider,
          apiProtocol: row.connection.apiProtocol,
        }
      } catch {
        throw new ModelConnectionStoreError("MODEL_CONNECTION_UNAVAILABLE")
      }
    },
  }
}

export type ModelConnectionStore = ReturnType<typeof createModelConnectionStore>
