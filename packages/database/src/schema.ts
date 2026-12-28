import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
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
    type: text("type", { enum: ["direct"] })
      .notNull()
      .default("direct"),
    participantLowId: uuid("participant_low_id")
      .notNull()
      .references(() => actors.id),
    participantHighId: uuid("participant_high_id")
      .notNull()
      .references(() => actors.id),
    lastSeq: bigint("last_seq", { mode: "bigint" }).notNull().default(sql`0`),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    unique("conversations_direct_pair").on(
      table.participantLowId,
      table.participantHighId,
    ),
    check("conversations_direct_only", sql`${table.type} = 'direct'`),
    check(
      "conversations_pair_order",
      sql`${table.participantLowId} < ${table.participantHighId}`,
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
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.actorId] }),
    index("conversation_members_actor_idx").on(
      table.actorId,
      table.conversationId,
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
    check("messages_positive_seq", sql`${table.seq} > 0`),
  ],
)

export const outboxEvents = flockai.table(
  "outbox_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: text("type", {
      enum: ["conversation.created", "message.created"],
    }).notNull(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id),
    messageId: uuid("message_id").references(() => messages.id),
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
    (${table.type} = 'conversation.created' and ${table.messageId} is null)
    or (${table.type} = 'message.created' and ${table.messageId} is not null)`,
    ),
  ],
)
