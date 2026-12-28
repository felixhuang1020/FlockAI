import { eq, sql } from "drizzle-orm"
import type { Database } from "./index"
import { conversations, messages, outboxEvents } from "./schema"

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0]

// Callers lock the conversation row and authorize the sender before allocating seq.
export async function appendMessage(
  tx: Transaction,
  conversation: Pick<typeof conversations.$inferSelect, "id" | "lastSeq">,
  message: Omit<typeof messages.$inferInsert, "conversationId" | "seq">,
) {
  const conversationId = conversation.id
  const seq = conversation.lastSeq + 1n
  await tx
    .update(conversations)
    .set({ lastSeq: seq, lastActivityAt: sql`clock_timestamp()` })
    .where(eq(conversations.id, conversationId))
  const [row] = await tx
    .insert(messages)
    .values({ ...message, conversationId, seq })
    .returning()
  if (!row) throw new Error("Message insert returned no row")
  await tx
    .insert(outboxEvents)
    .values({ type: "message.created", conversationId, messageId: row.id })
  return row
}
