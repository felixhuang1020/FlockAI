CREATE TABLE "flockai"."group_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"boundary_seq" bigint NOT NULL,
	"actor_id" uuid,
	"type" text NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_notices_text_len" CHECK (char_length("flockai"."group_notices"."text") between 1 and 300)
);
--> statement-breakpoint
CREATE TABLE "flockai"."message_reactions" (
	"conversation_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"emoji" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_reactions_message_id_actor_id_emoji_pk" PRIMARY KEY("message_id","actor_id","emoji"),
	CONSTRAINT "message_reactions_emoji_len" CHECK (char_length("flockai"."message_reactions"."emoji") between 1 and 16)
);
--> statement-breakpoint
ALTER TABLE "flockai"."outbox_events" DROP CONSTRAINT "outbox_event_type";--> statement-breakpoint
ALTER TABLE "flockai"."attachments" ADD COLUMN "purpose" text DEFAULT 'chat' NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD COLUMN "pinned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD COLUMN "is_muted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD COLUMN "marked_unread" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ADD COLUMN "announcement" text;--> statement-breakpoint
ALTER TABLE "flockai"."messages" ADD COLUMN "status" text DEFAULT 'completed' NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."messages" ADD COLUMN "recalled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "flockai"."messages" ADD COLUMN "forwarded" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."group_notices" ADD CONSTRAINT "group_notices_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "flockai"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."group_notices" ADD CONSTRAINT "group_notices_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."message_reactions" ADD CONSTRAINT "message_reactions_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."message_reactions" ADD CONSTRAINT "message_reactions_message_fk" FOREIGN KEY ("conversation_id","message_id") REFERENCES "flockai"."messages"("conversation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "group_notices_conv_idx" ON "flockai"."group_notices" USING btree ("conversation_id","boundary_seq","created_at");--> statement-breakpoint
CREATE INDEX "message_reactions_conversation_idx" ON "flockai"."message_reactions" USING btree ("conversation_id","message_id");--> statement-breakpoint
ALTER TABLE "flockai"."attachments" ADD CONSTRAINT "attachments_purpose" CHECK ("flockai"."attachments"."purpose" in ('chat','avatar'));--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ADD CONSTRAINT "conversations_announcement_len" CHECK ("flockai"."conversations"."announcement" is null or char_length("flockai"."conversations"."announcement") <= 500);--> statement-breakpoint
ALTER TABLE "flockai"."messages" ADD CONSTRAINT "messages_status" CHECK ("flockai"."messages"."status" in ('completed','recalled') and (("flockai"."messages"."status" = 'completed' and "flockai"."messages"."recalled_at" is null) or ("flockai"."messages"."status" = 'recalled' and "flockai"."messages"."recalled_at" is not null and "flockai"."messages"."text" = '')));--> statement-breakpoint
ALTER TABLE "flockai"."outbox_events" ADD CONSTRAINT "outbox_event_type" CHECK (
    ("flockai"."outbox_events"."type" in ('conversation.created','conversation.updated','receipt.updated') and "flockai"."outbox_events"."message_id" is null and "flockai"."outbox_events"."target_actor_id" is null)
    or ("flockai"."outbox_events"."type" in ('message.created','message.updated','reaction.updated') and "flockai"."outbox_events"."message_id" is not null and "flockai"."outbox_events"."target_actor_id" is null)
    or ("flockai"."outbox_events"."type" = 'member.updated' and "flockai"."outbox_events"."message_id" is null and "flockai"."outbox_events"."target_actor_id" is not null));