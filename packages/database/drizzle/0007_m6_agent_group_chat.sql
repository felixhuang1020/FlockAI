CREATE TABLE "flockai"."message_mentions" (
	"conversation_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	CONSTRAINT "message_mentions_message_id_actor_id_pk" PRIMARY KEY("message_id","actor_id")
);
--> statement-breakpoint
ALTER TABLE "flockai"."agent_runs" ADD COLUMN "agent_membership_version" integer;--> statement-breakpoint
ALTER TABLE "flockai"."agent_runs" ADD COLUMN "confirmed_tools" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."message_mentions" ADD CONSTRAINT "message_mentions_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."message_mentions" ADD CONSTRAINT "message_mentions_message_fk" FOREIGN KEY ("conversation_id","message_id") REFERENCES "flockai"."messages"("conversation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_mentions_conversation_idx" ON "flockai"."message_mentions" USING btree ("conversation_id","message_id");