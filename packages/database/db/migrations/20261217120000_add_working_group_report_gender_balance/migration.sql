-- Working group reports record how many members are women and men (for the Gender Equality Plan).
-- The rest of the members are "other or not disclosed". Nullable, so existing reports are
-- unaffected. Safe to run again.
ALTER TABLE "working_group_reports" ADD COLUMN IF NOT EXISTS "number_of_women" integer;--> statement-breakpoint
ALTER TABLE "working_group_reports" ADD COLUMN IF NOT EXISTS "number_of_men" integer;--> statement-breakpoint
ALTER TABLE "working_group_reports" DROP CONSTRAINT IF EXISTS "working_group_reports_gender_balance_check";--> statement-breakpoint
ALTER TABLE "working_group_reports" ADD CONSTRAINT "working_group_reports_gender_balance_check" CHECK ("working_group_reports"."number_of_women" >= 0 AND "working_group_reports"."number_of_men" >= 0 AND COALESCE("working_group_reports"."number_of_women", 0) + COALESCE("working_group_reports"."number_of_men", 0) <= "working_group_reports"."number_of_members");
