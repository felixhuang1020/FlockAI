import { withDeadline } from "@flockai/shared"
import { SQL } from "bun"
import { sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/bun-sql"
import { readDatabaseUrl } from "./config"

export { ensureHumanActor, updateDisplayName } from "./identity"
export { authSchema } from "./schema"

export function openDatabase(databaseUrl: string | undefined) {
  const client = new SQL(readDatabaseUrl(databaseUrl), { connectionTimeout: 5 })
  return { db: drizzle(client), close: () => client.close({ timeout: 2 }) }
}

export type Database = ReturnType<typeof openDatabase>["db"]

export function openReadinessProbe(databaseUrl: string | undefined) {
  const client = new SQL(readDatabaseUrl(databaseUrl), {
    max: 1,
    connectionTimeout: 2,
    connection: { statement_timeout: 2_000 },
  })
  const db = drizzle(client)

  // Health requests share the in-flight probe so they cannot build an unbounded query queue.
  let pending: Promise<void> | undefined

  return {
    check: () => {
      pending ??= db
        .execute<{ migrated: boolean }>(
          sql`select to_regclass('flockai.users') is not null
            and to_regclass('flockai.sessions') is not null
            and to_regclass('flockai.accounts') is not null
            and to_regclass('flockai.verifications') is not null
            and to_regclass('flockai.actors') is not null
            and to_regclass('flockai.conversations') is not null
            and to_regclass('flockai.conversation_members') is not null
            and to_regclass('flockai.messages') is not null
            and to_regclass('flockai.outbox_events') is not null
            and to_regclass('flockai.friendships') is not null
            and exists (select 1 from pg_attribute where attrelid = to_regclass('flockai.actors') and attname = 'agent_id' and not attisdropped)
            and exists (select 1 from pg_attribute where attrelid = to_regclass('flockai.agent_runs') and attname = 'result_message_id' and not attisdropped)
            and to_regclass('flockai.message_mentions') is not null as migrated`,
        )
        .then(([row]) => {
          if (!row?.migrated) {
            throw new Error("Database migrations are required")
          }
        })
        .finally(() => {
          pending = undefined
        })

      const probe = pending
      return withDeadline(2_500, () => probe)
    },
    close: () => client.close({ timeout: 2 }),
  }
}

export { createAgentChatView, createAgentDirectory } from "./agent-chat"
export { type AgentRunStore, createAgentRunStore } from "./agent-runs"
export {
  listFriendRows,
  requestFriend,
  respondToFriend,
  searchContacts,
} from "./friends"
export {
  changeGroupMember,
  createGroup,
  listActiveMembers,
  lockConversation,
  updateReadCursor,
} from "./groups"
export {
  chatRunTriggerVisible,
  insertDirect,
  insertMessage,
  isConversationMember,
  listConversationRows,
  listMessageRows,
  type MessageRow,
  markEventDelivered,
  mentionIdsByMessage,
  readConversationRow,
  readMessage,
  readOutboxBatch,
  visibleReply,
} from "./im"
