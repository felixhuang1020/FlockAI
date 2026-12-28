CREATE TABLE "flockai"."conversation_members" (
	"conversation_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_members_conversation_id_actor_id_pk" PRIMARY KEY("conversation_id","actor_id")
);
--> statement-breakpoint
CREATE TABLE "flockai"."conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text DEFAULT 'direct' NOT NULL,
	"participant_low_id" uuid NOT NULL,
	"participant_high_id" uuid NOT NULL,
	"last_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversations_direct_pair" UNIQUE("participant_low_id","participant_high_id"),
	CONSTRAINT "conversations_direct_only" CHECK ("flockai"."conversations"."type" = 'direct'),
	CONSTRAINT "conversations_pair_order" CHECK ("flockai"."conversations"."participant_low_id" < "flockai"."conversations"."participant_high_id")
);
--> statement-breakpoint
CREATE TABLE "flockai"."messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"sender_actor_id" uuid NOT NULL,
	"client_message_id" uuid NOT NULL,
	"seq" bigint NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_conversation_seq" UNIQUE("conversation_id","seq"),
	CONSTRAINT "messages_client_id" UNIQUE("conversation_id","sender_actor_id","client_message_id"),
	CONSTRAINT "messages_positive_seq" CHECK ("flockai"."messages"."seq" > 0)
);
--> statement-breakpoint
CREATE TABLE "flockai"."outbox_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text NOT NULL,
	"conversation_id" uuid NOT NULL,
	"message_id" uuid,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone,
	CONSTRAINT "outbox_event_type" CHECK (
    ("flockai"."outbox_events"."type" = 'conversation.created' and "flockai"."outbox_events"."message_id" is null)
    or ("flockai"."outbox_events"."type" = 'message.created' and "flockai"."outbox_events"."message_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD CONSTRAINT "conversation_members_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "flockai"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."conversation_members" ADD CONSTRAINT "conversation_members_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ADD CONSTRAINT "conversations_participant_low_id_actors_id_fk" FOREIGN KEY ("participant_low_id") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ADD CONSTRAINT "conversations_participant_high_id_actors_id_fk" FOREIGN KEY ("participant_high_id") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."messages" ADD CONSTRAINT "messages_sender_membership_fk" FOREIGN KEY ("conversation_id","sender_actor_id") REFERENCES "flockai"."conversation_members"("conversation_id","actor_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."outbox_events" ADD CONSTRAINT "outbox_events_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "flockai"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."outbox_events" ADD CONSTRAINT "outbox_events_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "flockai"."messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversation_members_actor_idx" ON "flockai"."conversation_members" USING btree ("actor_id","conversation_id");--> statement-breakpoint
CREATE INDEX "outbox_pending_idx" ON "flockai"."outbox_events" USING btree ("occurred_at","id") WHERE "flockai"."outbox_events"."delivered_at" is null;