CREATE TABLE "flockai"."attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"uploader_actor_id" uuid NOT NULL,
	"conversation_id" uuid,
	"message_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"object_key" text NOT NULL,
	"file_name" text NOT NULL,
	"declared_mime" text NOT NULL,
	"declared_size" integer NOT NULL,
	"size_bytes" integer,
	"mime_type" text,
	"state" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "attachments_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "attachments_state" CHECK ("flockai"."attachments"."state" in ('pending','ready','rejected')),
	CONSTRAINT "attachments_declared_size" CHECK ("flockai"."attachments"."declared_size" > 0),
	CONSTRAINT "attachments_binding" CHECK (("flockai"."attachments"."message_id" is null and "flockai"."attachments"."conversation_id" is null) or ("flockai"."attachments"."message_id" is not null and "flockai"."attachments"."conversation_id" is not null and "flockai"."attachments"."state" = 'ready'))
);
--> statement-breakpoint
ALTER TABLE "flockai"."attachments" ADD CONSTRAINT "attachments_uploader_actor_id_actors_id_fk" FOREIGN KEY ("uploader_actor_id") REFERENCES "flockai"."actors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."attachments" ADD CONSTRAINT "attachments_message_fk" FOREIGN KEY ("conversation_id","message_id") REFERENCES "flockai"."messages"("conversation_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachments_uploader_idx" ON "flockai"."attachments" USING btree ("uploader_actor_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "attachments_message_position_idx" ON "flockai"."attachments" USING btree ("message_id","position") WHERE "flockai"."attachments"."message_id" is not null;