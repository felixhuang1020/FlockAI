import type { AgentConfiguration, BotTemplate } from "@flockai/protocol"
import { and, eq, sql } from "drizzle-orm"
import { leastUsedAppearance } from "./agent-appearance"
import { actorPair } from "./friends"
import type { Database } from "./index"
import { appendMessage, type Transaction } from "./message-write"
import {
  actors,
  agents,
  conversationMembers,
  conversations,
  outboxEvents,
  users,
} from "./schema"

const configurationJson = sql`(case when jsonb_typeof(${agents.configuration}) = 'string' then (${agents.configuration} #>> '{}')::jsonb else ${agents.configuration} end)`

export async function ensureDirectConversation(
  tx: Transaction,
  humanActorId: string,
  agentActorId: string,
) {
  const [low, high] = actorPair(humanActorId, agentActorId)
  const [created] = await tx
    .insert(conversations)
    .values({ participantLowId: low, participantHighId: high })
    .onConflictDoNothing({
      target: [conversations.participantLowId, conversations.participantHighId],
    })
    .returning({ id: conversations.id })
  if (created) {
    await tx.insert(conversationMembers).values([
      { conversationId: created.id, actorId: low },
      { conversationId: created.id, actorId: high },
    ])
    await tx
      .insert(outboxEvents)
      .values({ type: "conversation.created", conversationId: created.id })
  }
  const [locked] = await tx
    .select({ id: conversations.id, lastSeq: conversations.lastSeq })
    .from(conversations)
    .where(
      and(
        eq(conversations.participantLowId, low),
        eq(conversations.participantHighId, high),
      ),
    )
    .for("update")
  if (!locked) throw new Error("Direct conversation row missing")
  return locked
}

export type CreateTemplateBotResult =
  | {
      status: "ok"
      agentId: string
      agentActorId: string
      conversationId: string
      created: boolean
    }
  | { status: "limit" }

/**
 * 模板一键秒建：在单一数据库事务内按用户行锁串行化。
 * - 同用户同一 sourceTemplateId 且未停用（enabled=true）的 Bot 幂等复用并打开其私聊；
 * - 新建 Bot 时写入预置配置、技能手册与快捷任务，并通过 appendMessage 写入 Bot 发送的欢迎消息
 *   （只产生 message.created outbox，绝不创建 agent_runs，不触发隐藏 LLM 回合）。
 */
export async function createTemplateBot(
  db: Database,
  params: {
    ownerUserId: string
    ownerActorId: string
    template: BotTemplate
    name?: string
    model: AgentConfiguration["model"]
  },
): Promise<CreateTemplateBotResult> {
  const { ownerUserId, ownerActorId, template, model } = params
  const finalName = (params.name?.trim() || template.name).slice(0, 80)

  return db.transaction(async (tx) => {
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, ownerUserId))
      .for("no key update")

    const [existing] = await tx
      .select({ id: agents.id })
      .from(agents)
      .where(
        and(
          eq(agents.ownerId, ownerUserId),
          eq(agents.enabled, true),
          sql`${configurationJson}->>'sourceTemplateId' = ${template.id}`,
        ),
      )
      .limit(1)

    if (existing) {
      const [actorRow] = await tx
        .select({ id: actors.id })
        .from(actors)
        .where(eq(actors.agentId, existing.id))
      if (!actorRow) throw new Error("Existing template bot actor missing")
      const conv = await ensureDirectConversation(tx, ownerActorId, actorRow.id)
      return {
        status: "ok" as const,
        agentId: existing.id,
        agentActorId: actorRow.id,
        conversationId: conv.id,
        created: false,
      }
    }

    const ownedCount = await tx
      .select({ id: agents.id })
      .from(agents)
      .where(eq(agents.ownerId, ownerUserId))
    if (ownedCount.length >= 100) return { status: "limit" as const }

    const configuration: AgentConfiguration = {
      name: finalName,
      instructions: template.instructions,
      model,
      sourceTemplateId: template.id,
      sourceTemplateVersion: template.version,
      skills: template.skills,
      quickPrompts: template.quickPrompts,
    }
    const [createdAgent] = await tx
      .insert(agents)
      .values({
        ownerId: ownerUserId,
        configuration,
        ...(await leastUsedAppearance(tx, ownerUserId)),
        description: template.summary.slice(0, 120),
        enabled: true,
      })
      .returning({ id: agents.id })
    if (!createdAgent) throw new Error("Template bot insert failed")

    const [actorRow] = await tx
      .insert(actors)
      .values({ type: "agent", agentId: createdAgent.id })
      .returning({ id: actors.id })
    if (!actorRow) throw new Error("Template bot actor insert failed")

    const conv = await ensureDirectConversation(tx, ownerActorId, actorRow.id)
    await appendMessage(tx, conv, {
      senderActorId: actorRow.id,
      clientMessageId: crypto.randomUUID(),
      text: template.welcomeMessage,
      format: "plain",
      status: "completed",
    })

    return {
      status: "ok" as const,
      agentId: createdAgent.id,
      agentActorId: actorRow.id,
      conversationId: conv.id,
      created: true,
    }
  })
}
