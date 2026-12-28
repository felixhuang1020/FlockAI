CREATE TABLE "flockai"."agent_daily_budget" (
	"owner_id" text NOT NULL,
	"day" text NOT NULL,
	"reserved_tokens" integer NOT NULL,
	CONSTRAINT "agent_daily_budget_owner_id_day_pk" PRIMARY KEY("owner_id","day")
);
--> statement-breakpoint
CREATE TABLE "flockai"."agent_run_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"kind" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone,
	CONSTRAINT "agent_run_events_revision" UNIQUE("run_id","revision")
);
--> statement-breakpoint
CREATE TABLE "flockai"."agent_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"trigger_message_id" uuid NOT NULL,
	"membership_version" integer NOT NULL,
	"configuration" jsonb NOT NULL,
	"allowed_tools" jsonb NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"previous_run_id" uuid,
	"state" text DEFAULT 'queued' NOT NULL,
	"lease_id" uuid,
	"lease_until" timestamp with time zone,
	"claims" integer DEFAULT 0 NOT NULL,
	"output" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "agent_runs_attempt_unique" UNIQUE("agent_id","trigger_message_id","attempt"),
	CONSTRAINT "agent_runs_valid_state" CHECK ("flockai"."agent_runs"."state" in ('queued','running','completed','failed','cancelled')),
	CONSTRAINT "agent_runs_lease_state" CHECK (("flockai"."agent_runs"."state" = 'running' and "flockai"."agent_runs"."lease_id" is not null and "flockai"."agent_runs"."lease_until" is not null) or ("flockai"."agent_runs"."state" <> 'running' and "flockai"."agent_runs"."lease_id" is null and "flockai"."agent_runs"."lease_until" is null)),
	CONSTRAINT "agent_runs_terminal_time" CHECK (("flockai"."agent_runs"."state" in ('completed','failed','cancelled')) = ("flockai"."agent_runs"."finished_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "flockai"."agent_tool_permissions" (
	"agent_id" uuid NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "agent_tool_permissions_agent_id_name_pk" PRIMARY KEY("agent_id","name")
);
--> statement-breakpoint
CREATE TABLE "flockai"."agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"configuration" jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "flockai"."tool_executions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"claim" integer NOT NULL,
	"call_id" text NOT NULL,
	"name" text NOT NULL,
	"state" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "tool_executions_call_unique" UNIQUE("run_id","claim","call_id")
);
--> statement-breakpoint
ALTER TABLE "flockai"."agent_daily_budget" ADD CONSTRAINT "agent_daily_budget_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "flockai"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agent_run_events" ADD CONSTRAINT "agent_run_events_run_id_agent_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "flockai"."agent_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agent_runs" ADD CONSTRAINT "agent_runs_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "flockai"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agent_runs" ADD CONSTRAINT "agent_runs_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agent_runs" ADD CONSTRAINT "agent_runs_conversation_id_trigger_message_id_messages_conversation_id_id_fk" FOREIGN KEY ("conversation_id","trigger_message_id") REFERENCES "flockai"."messages"("conversation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agent_runs" ADD CONSTRAINT "agent_runs_previous_run_id_agent_runs_id_fk" FOREIGN KEY ("previous_run_id") REFERENCES "flockai"."agent_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agent_tool_permissions" ADD CONSTRAINT "agent_tool_permissions_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "flockai"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agents" ADD CONSTRAINT "agents_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "flockai"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."tool_executions" ADD CONSTRAINT "tool_executions_run_id_agent_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "flockai"."agent_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_run_events_pending_idx" ON "flockai"."agent_run_events" USING btree ("occurred_at","id") WHERE "flockai"."agent_run_events"."kind" = 'queued' and "flockai"."agent_run_events"."delivered_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_runs_running_scope" ON "flockai"."agent_runs" USING btree ("agent_id","conversation_id") WHERE "flockai"."agent_runs"."state" = 'running';--> statement-breakpoint
CREATE INDEX "agent_runs_live_idx" ON "flockai"."agent_runs" USING btree ("state","lease_until","created_at");--> statement-breakpoint
CREATE INDEX "agents_owner_idx" ON "flockai"."agents" USING btree ("owner_id");