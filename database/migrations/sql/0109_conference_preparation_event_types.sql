ALTER TABLE "conferences" DROP CONSTRAINT "conferences_event_type_check";--> statement-breakpoint
ALTER TABLE "conferences" ADD COLUMN "preparation_date" date;--> statement-breakpoint
ALTER TABLE "conferences" ADD CONSTRAINT "conferences_event_type_check" CHECK ("conferences"."event_type" IN ('Conference', 'Workshop', 'Symposium', 'PDW', 'Research seminar', 'Journal special issue', 'Other'));