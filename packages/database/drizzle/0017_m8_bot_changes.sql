CREATE TABLE "flockai"."bot_change_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"text" text,
	"base_hash" text NOT NULL,
	"proposal_hash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "bot_change_kind" CHECK ("flockai"."bot_change_proposals"."kind" in ('memory','persona')),
	CONSTRAINT "bot_change_status" CHECK ("flockai"."bot_change_proposals"."status" in ('pending','accepted','dismissed')),
	CONSTRAINT "bot_change_content" CHECK (("flockai"."bot_change_proposals"."status" = 'pending' and "flockai"."bot_change_proposals"."text" is not null and char_length("flockai"."bot_change_proposals"."text") between 1 and case when "flockai"."bot_change_proposals"."kind" = 'memory' then 500 else 4000 end) or ("flockai"."bot_change_proposals"."status" <> 'pending' and "flockai"."bot_change_proposals"."text" is null))
);
--> statement-breakpoint
CREATE TABLE "flockai"."persona_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"instructions" text NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "persona_version_length" CHECK (char_length("flockai"."persona_versions"."instructions") between 1 and 4000),
	CONSTRAINT "persona_version_source" CHECK ("flockai"."persona_versions"."source" in ('manual','proposal','rollback'))
);
--> statement-breakpoint
ALTER TABLE "flockai"."bot_change_proposals" ADD CONSTRAINT "bot_change_proposals_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "flockai"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."bot_change_proposals" ADD CONSTRAINT "bot_change_proposals_run_id_agent_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "flockai"."agent_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."persona_versions" ADD CONSTRAINT "persona_versions_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "flockai"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bot_change_proposals_run_hash_idx" ON "flockai"."bot_change_proposals" USING btree ("run_id","proposal_hash");--> statement-breakpoint
CREATE INDEX "bot_change_proposals_agent_idx" ON "flockai"."bot_change_proposals" USING btree ("agent_id","created_at");--> statement-breakpoint
CREATE INDEX "persona_versions_agent_idx" ON "flockai"."persona_versions" USING btree ("agent_id","created_at","id");