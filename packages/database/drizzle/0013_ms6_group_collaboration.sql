ALTER TABLE "flockai"."conversations" ADD COLUMN "avatar_attachment_id" uuid;--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ADD COLUMN "invite_policy" text DEFAULT 'admins' NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ADD COLUMN "edit_info_policy" text DEFAULT 'admins' NOT NULL;--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ADD CONSTRAINT "conversations_avatar_attachment_id_attachments_id_fk" FOREIGN KEY ("avatar_attachment_id") REFERENCES "flockai"."attachments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ADD CONSTRAINT "conversations_invite_policy" CHECK ("flockai"."conversations"."invite_policy" in ('admins', 'all'));--> statement-breakpoint
ALTER TABLE "flockai"."conversations" ADD CONSTRAINT "conversations_edit_info_policy" CHECK ("flockai"."conversations"."edit_info_policy" in ('admins', 'all'));