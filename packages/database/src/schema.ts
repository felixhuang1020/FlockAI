import type { AgentConfiguration, AgentFailure } from "@flockai/protocol"
import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

export const flockai = pgSchema("flockai")

const time = (name: string) => timestamp(name, { withTimezone: true })

export const users = flockai.table("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: time("created_at").notNull().defaultNow(),
  updatedAt: time("updated_at").notNull().defaultNow(),
})

export const sessions = flockai.table(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: time("expires_at").notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)],
)

export const accounts = flockai.table(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: time("access_token_expires_at"),
    refreshTokenExpiresAt: time("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (table) => [index("accounts_user_id_idx").on(table.userId)],
)

export const verifications = flockai.table(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: time("expires_at").notNull(),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (table) => [index("verifications_identifier_idx").on(table.identifier)],
)

export const actors = flockai.table(
  "actors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: text("type", { enum: ["human", "agent"] })
      .notNull()
      .default("human"),
    userId: text("user_id")
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id")
      .unique()
      .references(() => agents.id),
  },
  (table) => [
    check(
      "actors_identity_kind",
      sql`(${table.type} = 'human' and ${table.userId} is not null and ${table.agentId} is null) or (${table.type} = 'agent' and ${table.userId} is null and ${table.agentId} is not null)`,
    ),
  ],
)

export const authSchema = {
  user: users,
  session: sessions,
  account: accounts,
  verification: verifications,
}

export const conversations = flockai.table(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: text("type", { enum: ["direct", "group"] })
      .notNull()
      .default("direct"),
    participantLowId: uuid("participant_low_id").references(() => actors.id),
    participantHighId: uuid("participant_high_id").references(() => actors.id),
    title: text("title"),
    lastActivityAt: timestamp("last_activity_at", {
      withTimezone: true,
      precision: 3,
    })
      .notNull()
      .defaultNow(),
    lastSeq: bigint("last_seq", { mode: "bigint" }).notNull().default(sql`0`),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    unique("conversations_direct_pair").on(
      table.participantLowId,
      table.participantHighId,
    ),
    check(
      "conversations_kind",
      sql`
      (${table.type} = 'direct' and ${table.title} is null
       and ${table.participantLowId} is not null and ${table.participantHighId} is not null
       and ${table.participantLowId} < ${table.participantHighId})
      or (${table.type} = 'group' and ${table.title} is not null
       and ${table.participantLowId} is null and ${table.participantHighId} is null)`,
    ),
  ],
)

export const conversationMembers = flockai.table(
  "conversation_members",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => actors.id),
    joinedAt: time("joined_at").notNull().defaultNow(),
    role: text("role", { enum: ["owner", "admin", "member"] })
      .notNull()
      .default("member"),
    removedAt: time("removed_at"),
    visibleAfterSeq: bigint("visible_after_seq", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    lastReadSeq: bigint("last_read_seq", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    membershipVersion: integer("membership_version").notNull().default(1),
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.actorId] }),
    index("conversation_members_actor_idx").on(
      table.actorId,
      table.conversationId,
    ),
    uniqueIndex("conversation_members_owner_idx")
      .on(table.conversationId)
      .where(sql`${table.role} = 'owner'`),
    check(
      "conversation_members_role",
      sql`${table.role} in ('owner','admin','member')`,
    ),
    check(
      "conversation_members_read_boundary",
      sql`${table.visibleAfterSeq} >= 0 and ${table.lastReadSeq} >= ${table.visibleAfterSeq}`,
    ),
  ],
)

export const messages = flockai.table(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id").notNull(),
    senderActorId: uuid("sender_actor_id").notNull(),
    clientMessageId: uuid("client_message_id").notNull(),
    seq: bigint("seq", { mode: "bigint" }).notNull(),
    text: text("text").notNull(),
    format: text("format", { enum: ["plain", "markdown"] })
      .notNull()
      .default("plain"),
    replyToMessageId: uuid("reply_to_message_id"),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    unique("messages_conversation_seq").on(table.conversationId, table.seq),
    unique("messages_client_id").on(
      table.conversationId,
      table.senderActorId,
      table.clientMessageId,
    ),
    foreignKey({
      name: "messages_sender_membership_fk",
      columns: [table.conversationId, table.senderActorId],
      foreignColumns: [
        conversationMembers.conversationId,
        conversationMembers.actorId,
      ],
    }),
    unique("messages_conversation_id").on(table.conversationId, table.id),
    foreignKey({
      name: "messages_reply_conversation_fk",
      columns: [table.conversationId, table.replyToMessageId],
      foreignColumns: [table.conversationId, table.id],
    }),
    check("messages_positive_seq", sql`${table.seq} > 0`),
    check("messages_format", sql`${table.format} in ('plain','markdown')`),
  ],
)

export const messageMentions = flockai.table(
  "message_mentions",
  {
    conversationId: uuid("conversation_id").notNull(),
    messageId: uuid("message_id").notNull(),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => actors.id),
  },
  (table) => [
    primaryKey({ columns: [table.messageId, table.actorId] }),
    index("message_mentions_conversation_idx").on(
      table.conversationId,
      table.messageId,
    ),
    foreignKey({
      name: "message_mentions_message_fk",
      columns: [table.conversationId, table.messageId],
      foreignColumns: [messages.conversationId, messages.id],
    }),
  ],
)

export const outboxEvents = flockai.table(
  "outbox_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: text("type", {
      enum: [
        "conversation.created",
        "message.created",
        "member.updated",
        "receipt.updated",
      ],
    }).notNull(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id),
    messageId: uuid("message_id").references(() => messages.id),
    targetActorId: uuid("target_actor_id").references(() => actors.id),
    occurredAt: time("occurred_at").notNull().defaultNow(),
    deliveredAt: time("delivered_at"),
  },
  (table) => [
    index("outbox_pending_idx")
      .on(table.occurredAt, table.id)
      .where(sql`${table.deliveredAt} is null`),
    check(
      "outbox_event_type",
      sql`
    (${table.type} in ('conversation.created','receipt.updated') and ${table.messageId} is null and ${table.targetActorId} is null)
    or (${table.type} = 'message.created' and ${table.messageId} is not null and ${table.targetActorId} is null)
    or (${table.type} = 'member.updated' and ${table.messageId} is null and ${table.targetActorId} is not null)`,
    ),
  ],
)

export const friendships = flockai.table(
  "friendships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorLowId: uuid("actor_low_id")
      .notNull()
      .references(() => actors.id),
    actorHighId: uuid("actor_high_id")
      .notNull()
      .references(() => actors.id),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => actors.id),
    status: text("status", { enum: ["pending", "accepted", "rejected"] })
      .notNull()
      .default("pending"),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (table) => [
    unique("friendships_pair").on(table.actorLowId, table.actorHighId),
    index("friendships_high_idx").on(table.actorHighId),
    check(
      "friendships_pair_valid",
      sql`${table.actorLowId} < ${table.actorHighId}
    and ${table.requestedBy} in (${table.actorLowId}, ${table.actorHighId})`,
    ),
    check(
      "friendships_status",
      sql`${table.status} in ('pending','accepted','rejected')`,
    ),
  ],
)

export const agents = flockai.table(
  "agents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id),
    configuration: jsonb("configuration").$type<AgentConfiguration>().notNull(),
    enabled: boolean("enabled").notNull().default(true),
    avatar: text("avatar", { enum: ["orbit", "spark", "leaf"] })
      .notNull()
      .default("orbit"),
  },
  (table) => [index("agents_owner_idx").on(table.ownerId)],
)

// Bun SQL with the current Drizzle encoder can persist a JSON object as a JSON string.
export const agentDisplayName = sql<string | null>`(case
  when jsonb_typeof(${agents.configuration}) = 'string' then (${agents.configuration} #>> '{}')::jsonb
  else ${agents.configuration} end)->>'name'`

export const agentToolPermissions = flockai.table(
  "agent_tool_permissions",
  {
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
  },
  (table) => [primaryKey({ columns: [table.agentId, table.name] })],
)

export const agentRuns = flockai.table(
  "agent_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agents.id),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => actors.id),
    conversationId: uuid("conversation_id").notNull(),
    triggerMessageId: uuid("trigger_message_id").notNull(),
    membershipVersion: integer("membership_version").notNull(),
    agentMembershipVersion: integer("agent_membership_version"),
    confirmedTools: jsonb("confirmed_tools")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    replyActorId: uuid("reply_actor_id").references(() => actors.id),
    resultMessageId: uuid("result_message_id").unique(),
    configuration: jsonb("configuration").$type<AgentConfiguration>().notNull(),
    allowedTools: jsonb("allowed_tools").$type<string[]>().notNull(),
    attempt: integer("attempt").notNull().default(1),
    previousRunId: uuid("previous_run_id"),
    state: text("state", {
      enum: ["queued", "running", "completed", "failed", "cancelled"],
    })
      .notNull()
      .default("queued"),
    leaseId: uuid("lease_id"),
    leaseUntil: time("lease_until"),
    claims: integer("claims").notNull().default(0),
    output: text("output").notNull().default(""),
    revision: integer("revision").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    error: text("error").$type<AgentFailure>(),
    createdAt: time("created_at").notNull().defaultNow(),
    finishedAt: time("finished_at"),
  },
  (table) => [
    unique("agent_runs_attempt_unique").on(
      table.agentId,
      table.triggerMessageId,
      table.attempt,
    ),
    uniqueIndex("agent_runs_running_scope")
      .on(table.agentId, table.conversationId)
      .where(sql`${table.state} = 'running'`),
    index("agent_runs_chat_idx")
      .on(table.conversationId, table.actorId, table.createdAt)
      .where(sql`${table.replyActorId} is not null`),
    index("agent_runs_live_idx").on(
      table.state,
      table.leaseUntil,
      table.createdAt,
    ),
    foreignKey({
      columns: [table.conversationId, table.triggerMessageId],
      foreignColumns: [messages.conversationId, messages.id],
    }),
    foreignKey({
      columns: [table.conversationId, table.resultMessageId],
      foreignColumns: [messages.conversationId, messages.id],
    }),
    check(
      "agent_runs_result_state",
      sql`(${table.resultMessageId} is not null) = (${table.replyActorId} is not null and ${table.state} = 'completed')`,
    ),
    foreignKey({ columns: [table.previousRunId], foreignColumns: [table.id] }),
    check(
      "agent_runs_valid_state",
      sql`${table.state} in ('queued','running','completed','failed','cancelled')`,
    ),
    check(
      "agent_runs_lease_state",
      sql`(${table.state} = 'running' and ${table.leaseId} is not null and ${table.leaseUntil} is not null) or (${table.state} <> 'running' and ${table.leaseId} is null and ${table.leaseUntil} is null)`,
    ),
    check(
      "agent_runs_terminal_time",
      sql`(${table.state} in ('completed','failed','cancelled')) = (${table.finishedAt} is not null)`,
    ),
  ],
)

export const agentRunEvents = flockai.table(
  "agent_run_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentRuns.id),
    revision: integer("revision").notNull(),
    kind: text("kind", {
      enum: [
        "queued",
        "started",
        "snapshot",
        "completed",
        "failed",
        "cancelled",
      ],
    }).notNull(),
    // Output is stored on the run. The outbox carries only metadata.
    occurredAt: time("occurred_at").notNull().defaultNow(),
    deliveredAt: time("delivered_at"),
    publishedAt: time("published_at"),
  },
  (table) => [
    index("agent_run_events_web_pending_idx")
      .on(table.occurredAt, table.id)
      .where(sql`${table.publishedAt} is null`),
    unique("agent_run_events_revision").on(table.runId, table.revision),
    index("agent_run_events_pending_idx")
      .on(table.occurredAt, table.id)
      .where(sql`${table.kind} = 'queued' and ${table.deliveredAt} is null`),
  ],
)

export const toolExecutions = flockai.table(
  "tool_executions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentRuns.id),
    claim: integer("claim").notNull(),
    callId: text("call_id").notNull(),
    name: text("name").notNull(),
    state: text("state", {
      enum: ["running", "completed", "failed", "interrupted"],
    }).notNull(),
    createdAt: time("created_at").notNull().defaultNow(),
    finishedAt: time("finished_at"),
  },
  (table) => [
    unique("tool_executions_call_unique").on(
      table.runId,
      table.claim,
      table.callId,
    ),
  ],
)

export const agentDailyBudget = flockai.table(
  "agent_daily_budget",
  {
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id),
    day: text("day").notNull(),
    reservedTokens: integer("reserved_tokens").notNull(),
  },
  (table) => [primaryKey({ columns: [table.ownerId, table.day] })],
)
