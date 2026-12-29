CREATE TABLE "flockai"."agent_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"source_run_id" uuid NOT NULL,
	"source_message_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_agent_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"proposal_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_proposals_status_check" CHECK ("flockai"."agent_proposals"."status" in ('pending','accepted','dismissed','expired')),
	CONSTRAINT "agent_proposals_hash_len" CHECK (char_length("flockai"."agent_proposals"."proposal_hash") = 64)
);
--> statement-breakpoint
ALTER TABLE "flockai"."agent_proposals" ADD CONSTRAINT "agent_proposals_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "flockai"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agent_proposals" ADD CONSTRAINT "agent_proposals_source_run_id_agent_runs_id_fk" FOREIGN KEY ("source_run_id") REFERENCES "flockai"."agent_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agent_proposals" ADD CONSTRAINT "agent_proposals_source_message_id_messages_id_fk" FOREIGN KEY ("source_message_id") REFERENCES "flockai"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agent_proposals" ADD CONSTRAINT "agent_proposals_created_agent_id_agents_id_fk" FOREIGN KEY ("created_agent_id") REFERENCES "flockai"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_proposals_run_hash_idx" ON "flockai"."agent_proposals" USING btree ("source_run_id","proposal_hash");--> statement-breakpoint
CREATE INDEX "agent_proposals_owner_idx" ON "flockai"."agent_proposals" USING btree ("owner_id","created_at");