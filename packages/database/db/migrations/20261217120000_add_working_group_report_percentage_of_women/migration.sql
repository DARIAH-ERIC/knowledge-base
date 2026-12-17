-- Working group reports record the share of women among members (for the Gender Equality Plan),
-- as a whole percentage. Nullable, so existing reports are unaffected. Safe to run again.
ALTER TABLE "working_group_reports" ADD COLUMN IF NOT EXISTS "percentage_of_women" integer;--> statement-breakpoint
ALTER TABLE "working_group_reports" DROP CONSTRAINT IF EXISTS "working_group_reports_percentage_of_women_range_check";--> statement-breakpoint
ALTER TABLE "working_group_reports" ADD CONSTRAINT "working_group_reports_percentage_of_women_range_check" CHECK ("working_group_reports"."percentage_of_women" BETWEEN 0 AND 100);
