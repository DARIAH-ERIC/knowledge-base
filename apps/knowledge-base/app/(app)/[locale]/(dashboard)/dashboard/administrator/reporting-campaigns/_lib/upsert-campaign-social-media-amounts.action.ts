"use server";

import * as schema from "@dariah-eric/database/schema";
import { reportingCampaignSocialMediaCategoryEnum } from "@dariah-eric/database/schema";
import { getExtracted } from "next-intl/server";

import { checkCampaignEditable } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/campaign-readiness";
import { removeClearedCampaignAmounts } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/remove-cleared-campaign-amounts";
import { UpsertCampaignSocialMediaAmountsActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/upsert-campaign-social-media-amounts.schema";
import { inArray } from "@/lib/db/sql";
import { createMutationAction } from "@/lib/server/create-mutation-action";

export const upsertCampaignSocialMediaAmountsAction = createMutationAction({
	schema: UpsertCampaignSocialMediaAmountsActionInputSchema,
	access: "admin",
	audit: { action: "update", subjectType: "reporting_campaigns" },
	revalidate: "/[locale]/dashboard/administrator/reporting-campaigns",

	preCheck({ input }) {
		return checkCampaignEditable(input.id);
	},

	async mutate(tx, input) {
		const t = await getExtracted();
		const { id, ...amounts } = input;

		for (const category of reportingCampaignSocialMediaCategoryEnum) {
			const amount = amounts[category];
			if (amount == null) {
				continue;
			}

			await tx
				.insert(schema.reportingCampaignSocialMediaAmounts)
				.values({ campaignId: id, category, amount })
				.onConflictDoUpdate({
					target: [
						schema.reportingCampaignSocialMediaAmounts.campaignId,
						schema.reportingCampaignSocialMediaAmounts.category,
					],
					set: { amount },
				});
		}

		await removeClearedCampaignAmounts(tx, {
			campaignId: input.id,
			cleared: inArray(
				schema.reportingCampaignSocialMediaAmounts.category,
				reportingCampaignSocialMediaCategoryEnum.filter((key) => amounts[key] == null),
			),
			isRequired: true,
			table: schema.reportingCampaignSocialMediaAmounts,
		});

		return { subjectId: id, successMessage: t("Saved.") };
	},
});
