import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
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
    type: text("type", { enum: ["human"] })
      .notNull()
      .default("human"),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [check("actors_human_type", sql`${table.type} = 'human'`)],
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
