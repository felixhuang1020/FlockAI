ALTER TABLE "flockai"."actors" DROP CONSTRAINT "actors_human_type";--> statement-breakpoint
ALTER TABLE "flockai"."actors" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."actors" ADD COLUMN "agent_id" uuid;--> statement-breakpoint
ALTER TABLE "flockai"."agent_run_events" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "flockai"."agent_runs" ADD COLUMN "reply_actor_id" uuid;--> statement-breakpoint
ALTER TABLE "flockai"."agent_runs" ADD COLUMN "result_message_id" uuid;--> statement-breakpoint
ALTER TABLE "flockai"."agents" ADD COLUMN "avatar" text DEFAULT 'orbit' NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."actors" ADD CONSTRAINT "actors_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "flockai"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agent_runs" ADD CONSTRAINT "agent_runs_reply_actor_id_actors_id_fk" FOREIGN KEY ("reply_actor_id") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agent_runs" ADD CONSTRAINT "agent_runs_conversation_id_result_message_id_messages_conversation_id_id_fk" FOREIGN KEY ("conversation_id","result_message_id") REFERENCES "flockai"."messages"("conversation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_run_events_web_pending_idx" ON "flockai"."agent_run_events" USING btree ("occurred_at","id") WHERE "flockai"."agent_run_events"."published_at" is null;--> statement-breakpoint
ALTER TABLE "flockai"."actors" ADD CONSTRAINT "actors_agent_id_unique" UNIQUE("agent_id");--> statement-breakpoint
ALTER TABLE "flockai"."agent_runs" ADD CONSTRAINT "agent_runs_result_message_id_unique" UNIQUE("result_message_id");--> statement-breakpoint
ALTER TABLE "flockai"."actors" ADD CONSTRAINT "actors_identity_kind" CHECK (("flockai"."actors"."type" = 'human' and "flockai"."actors"."user_id" is not null and "flockai"."actors"."agent_id" is null) or ("flockai"."actors"."type" = 'agent' and "flockai"."actors"."user_id" is null and "flockai"."actors"."agent_id" is not null));--> statement-breakpoint
ALTER TABLE "flockai"."agent_runs" ADD CONSTRAINT "agent_runs_result_state" CHECK (("flockai"."agent_runs"."result_message_id" is not null) = ("flockai"."agent_runs"."reply_actor_id" is not null and "flockai"."agent_runs"."state" = 'completed'));--> statement-breakpoint
INSERT INTO "flockai"."actors" ("type", "agent_id")
SELECT 'agent', "id" FROM "flockai"."agents"
ON CONFLICT ("agent_id") DO NOTHING;
--> statement-breakpoint
UPDATE "flockai"."agent_run_events" SET "published_at" = now();
