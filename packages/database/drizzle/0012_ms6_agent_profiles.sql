ALTER TABLE "flockai"."agents" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."agents" ADD COLUMN "color" text DEFAULT 'clay' NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."agents" ADD COLUMN "avatar_attachment_id" uuid;--> statement-breakpoint
ALTER TABLE "flockai"."agents" ADD CONSTRAINT "agents_avatar_attachment_id_attachments_id_fk" FOREIGN KEY ("avatar_attachment_id") REFERENCES "flockai"."attachments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."agents" ADD CONSTRAINT "agents_description_length" CHECK (char_length("flockai"."agents"."description") <= 120);--> statement-breakpoint
ALTER TABLE "flockai"."agents" ADD CONSTRAINT "agents_color_palette" CHECK ("flockai"."agents"."color" in ('clay','fern','fjord','mauve','ochre','slate','rose','teal','indigo','olive'));