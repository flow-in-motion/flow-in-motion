ALTER TABLE "hdr_people" DROP CONSTRAINT "hdr_people_category_check";--> statement-breakpoint
ALTER TABLE "hdr_people" ADD COLUMN "student_classification" text;--> statement-breakpoint
ALTER TABLE "hdr_people" ADD CONSTRAINT "hdr_people_student_classification_check" CHECK ("hdr_people"."student_classification" IS NULL OR "hdr_people"."student_classification" IN ('Domestic', 'International'));--> statement-breakpoint
ALTER TABLE "hdr_people" ADD CONSTRAINT "hdr_people_category_check" CHECK ("hdr_people"."category" IN ('Current', 'Potential', 'Did not proceed'));
--> statement-breakpoint
GRANT UPDATE (student_classification) ON public.hdr_people TO research_tracker_app;
