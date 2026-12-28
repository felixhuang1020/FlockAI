CREATE TABLE "flockai"."friendships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_low_id" uuid NOT NULL,
	"actor_high_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "friendships_pair" UNIQUE("actor_low_id","actor_high_id"),
	CONSTRAINT "friendships_pair_valid" CHECK ("flockai"."friendships"."actor_low_id" < "flockai"."friendships"."actor_high_id"
    and "flockai"."friendships"."requested_by" in ("flockai"."friendships"."actor_low_id", "flockai"."friendships"."actor_high_id")),
	CONSTRAINT "friendships_status" CHECK ("flockai"."friendships"."status" in ('pending','accepted','rejected'))
);
--> statement-breakpoint
ALTER TABLE "flockai"."conversations" DROP CONSTRAINT "conversations_direct_only";--> statement-breakpoint
ALTER TABLE "flockai"."conversations" DROP CONSTRAINT "conversations_pair_order";--> statement-breakpoint
ALTER TABLE "flockai"."outbox_events" DROP CONSTRAINT "outbox_event_type";--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ALTER COLUMN "participant_low_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ALTER COLUMN "participant_high_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD COLUMN "role" text DEFAULT 'member' NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD COLUMN "visible_after_seq" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD COLUMN "last_read_seq" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD COLUMN "membership_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ADD COLUMN "last_activity_at" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."messages" ADD COLUMN "format" text DEFAULT 'plain' NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."messages" ADD COLUMN "reply_to_message_id" uuid;--> statement-breakpoint
ALTER TABLE "flockai"."outbox_events" ADD COLUMN "target_actor_id" uuid;--> statement-breakpoint
ALTER TABLE "flockai"."friendships" ADD CONSTRAINT "friendships_actor_low_id_actors_id_fk" FOREIGN KEY ("actor_low_id") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."friendships" ADD CONSTRAINT "friendships_actor_high_id_actors_id_fk" FOREIGN KEY ("actor_high_id") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."friendships" ADD CONSTRAINT "friendships_requested_by_actors_id_fk" FOREIGN KEY ("requested_by") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "friendships_high_idx" ON "flockai"."friendships" USING btree ("actor_high_id");--> statement-breakpoint
ALTER TABLE "flockai"."messages" ADD CONSTRAINT "messages_conversation_id" UNIQUE("conversation_id","id");--> statement-breakpoint
ALTER TABLE "flockai"."messages" ADD CONSTRAINT "messages_reply_conversation_fk" FOREIGN KEY ("conversation_id","reply_to_message_id") REFERENCES "flockai"."messages"("conversation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."outbox_events" ADD CONSTRAINT "outbox_events_target_actor_id_actors_id_fk" FOREIGN KEY ("target_actor_id") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_members_owner_idx" ON "flockai"."conversation_members" USING btree ("conversation_id") WHERE "flockai"."conversation_members"."role" = 'owner';--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD CONSTRAINT "conversation_members_role" CHECK ("flockai"."conversation_members"."role" in ('owner','admin','member'));--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD CONSTRAINT "conversation_members_read_boundary" CHECK ("flockai"."conversation_members"."visible_after_seq" >= 0 and "flockai"."conversation_members"."last_read_seq" >= "flockai"."conversation_members"."visible_after_seq");--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ADD CONSTRAINT "conversations_kind" CHECK (
      ("flockai"."conversations"."type" = 'direct' and "flockai"."conversations"."title" is null
       and "flockai"."conversations"."participant_low_id" is not null and "flockai"."conversations"."participant_high_id" is not null
       and "flockai"."conversations"."participant_low_id" < "flockai"."conversations"."participant_high_id")
      or ("flockai"."conversations"."type" = 'group' and "flockai"."conversations"."title" is not null
       and "flockai"."conversations"."participant_low_id" is null and "flockai"."conversations"."participant_high_id" is null));--> statement-breakpoint
ALTER TABLE "flockai"."messages" ADD CONSTRAINT "messages_format" CHECK ("flockai"."messages"."format" in ('plain','markdown'));--> statement-breakpoint
ALTER TABLE "flockai"."outbox_events" ADD CONSTRAINT "outbox_event_type" CHECK (
    ("flockai"."outbox_events"."type" in ('conversation.created','receipt.updated') and "flockai"."outbox_events"."message_id" is null and "flockai"."outbox_events"."target_actor_id" is null)
    or ("flockai"."outbox_events"."type" = 'message.created' and "flockai"."outbox_events"."message_id" is not null and "flockai"."outbox_events"."target_actor_id" is null)
    or ("flockai"."outbox_events"."type" = 'member.updated' and "flockai"."outbox_events"."message_id" is null and "flockai"."outbox_events"."target_actor_id" is not null));
--> statement-breakpoint
UPDATE "flockai"."conversations" SET "last_activity_at" = COALESCE(
  (SELECT MAX("created_at") FROM "flockai"."messages" WHERE "conversation_id" = "conversations"."id"),
  "conversations"."created_at"
);
--> statement-breakpoint
UPDATE "flockai"."conversation_members" AS "member"
SET "last_read_seq" = "conversation"."last_seq"
FROM "flockai"."conversations" AS "conversation"
WHERE "member"."conversation_id" = "conversation"."id";
