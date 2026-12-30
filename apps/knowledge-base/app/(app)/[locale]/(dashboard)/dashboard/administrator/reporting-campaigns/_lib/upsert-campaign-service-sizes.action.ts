"use server";

import * as schema from "@dariah-eric/database/schema";
import { getExtracted } from "next-intl/server";

import { checkCampaignEditable } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/campaign-readiness";
import { removeClearedCampaignAmounts } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/remove-cleared-campaign-amounts";
import { UpsertCampaignServiceSizesActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/upsert-campaign-service-sizes.schema";
import { inArray } from "@/lib/db/sql";
import { createMutationAction } from "@/lib/server/create-mutation-action";

export const upsertCampaignServiceSizesAction = createMutationAction({
	schema: UpsertCampaignServiceSizesActionInputSchema,
	access: "admin",
	audit: { action: "update", subjectType: "reporting_campaigns" },
	revalidate: "/[locale]/dashboard/administrator/reporting-campaigns",

	preCheck({ input }) {
		return checkCampaignEditable(input.id);
	},

	async mutate(tx, input) {
		const t = await getExtracted();

		const sizes = [
			{
				serviceSize: "small" as const,
				threshold: input.small_threshold,
				amount: input.small_amount,
			},
			{
				serviceSize: "medium" as const,
				threshold: input.medium_threshold,
				amount: input.medium_amount,
			},
			{
				serviceSize: "large" as const,
				threshold: input.large_threshold,
				amount: input.large_amount,
			},
			{
				// Marked by the country reporter, not matched by visits.
				serviceSize: "important" as const,
				threshold: undefined,
				amount: input.important_amount,
			},
			{
				serviceSize: "core" as const,
				threshold: undefined,
				amount: input.core_amount,
			},
		];

		for (const { serviceSize, threshold, amount } of sizes) {
			if (amount == null) {
				continue;
			}

			await tx
				.insert(schema.reportingCampaignServiceSizes)
				.values({
					campaignId: input.id,
					serviceSize,
					visitsThreshold: threshold ?? null,
					amount,
				})
				.onConflictDoUpdate({
					target: [
						schema.reportingCampaignServiceSizes.campaignId,
						schema.reportingCampaignServiceSizes.serviceSize,
					],
					set: { visitsThreshold: threshold ?? null, amount },
				});
		}

		await removeClearedCampaignAmounts(tx, {
			campaignId: input.id,
			cleared: inArray(
				schema.reportingCampaignServiceSizes.serviceSize,
				sizes.filter(({ amount }) => amount == null).map(({ serviceSize }) => serviceSize),
			),
			isRequired: true,
			table: schema.reportingCampaignServiceSizes,
		});

		return { subjectId: input.id, successMessage: t("Saved.") };
	},
});
