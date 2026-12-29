ALTER TABLE "flockai"."agents" ADD COLUMN "is_primary" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."agents" ADD COLUMN "created_by_agent_id" uuid;--> statement-breakpoint
ALTER TABLE "flockai"."agents" ADD CONSTRAINT "agents_created_by_agent_id_agents_id_fk" FOREIGN KEY ("created_by_agent_id") REFERENCES "flockai"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agents_primary_owner_idx" ON "flockai"."agents" USING btree ("owner_id") WHERE "flockai"."agents"."is_primary" = true;