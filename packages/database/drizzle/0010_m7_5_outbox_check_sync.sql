ALTER TABLE "flockai"."outbox_events" DROP CONSTRAINT "outbox_event_type";--> statement-breakpoint
ALTER TABLE "flockai"."outbox_events" ADD CONSTRAINT "outbox_event_type" CHECK (
    ("flockai"."outbox_events"."type" in ('conversation.created','conversation.updated','receipt.updated') and "flockai"."outbox_events"."message_id" is null and "flockai"."outbox_events"."target_actor_id" is null)
    or ("flockai"."outbox_events"."type" in ('message.created','message.updated','reaction.updated') and "flockai"."outbox_events"."message_id" is not null and "flockai"."outbox_events"."target_actor_id" is null)
    or ("flockai"."outbox_events"."type" = 'member.updated' and "flockai"."outbox_events"."message_id" is null and "flockai"."outbox_events"."target_actor_id" is not null));