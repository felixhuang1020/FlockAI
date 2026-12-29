CREATE TABLE "flockai"."agent_memory_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_memory_note_length" CHECK (char_length(trim("flockai"."agent_memory_notes"."text")) between 1 and 500)
);
--> statement-breakpoint
ALTER TABLE "flockai"."agents" ADD COLUMN "memory_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."agent_memory_notes" ADD CONSTRAINT "agent_memory_notes_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "flockai"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_memory_notes_agent_idx" ON "flockai"."agent_memory_notes" USING btree ("agent_id","created_at","id");