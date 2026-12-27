"use server";

import * as schema from "@dariah-eric/database/schema";
import { getExtracted } from "next-intl/server";

import { checkCampaignEditable } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/campaign-readiness";
import { removeClearedCampaignAmounts } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/remove-cleared-campaign-amounts";
import { UpsertCampaignCountryThresholdsActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/upsert-campaign-country-thresholds.schema";
import { inArray } from "@/lib/db/sql";
import { createMutationAction } from "@/lib/server/create-mutation-action";

export const upsertCampaignCountryThresholdsAction = createMutationAction({
	schema: UpsertCampaignCountryThresholdsActionInputSchema,
	access: "admin",
	audit: { action: "update", subjectType: "reporting_campaigns" },
	revalidate: "/[locale]/dashboard/administrator/reporting-campaigns",

	preCheck({ input }) {
		return checkCampaignEditable(input.id);
	},

	async mutate(tx, input) {
		const t = await getExtracted();

		if (input.amounts != null) {
			// the form keys amounts by country document id.
			for (const [countryDocumentId, amount] of Object.entries(input.amounts)) {
				await tx
					.insert(schema.reportingCampaignCountryThresholds)
					.values({ campaignId: input.id, countryDocumentId, amount })
					.onConflictDoUpdate({
						target: [
							schema.reportingCampaignCountryThresholds.campaignId,
							schema.reportingCampaignCountryThresholds.countryDocumentId,
						],
						set: { amount },
					});
			}
		}

		await removeClearedCampaignAmounts(tx, {
			campaignId: input.id,
			cleared: inArray(
				schema.reportingCampaignCountryThresholds.countryDocumentId,
				input.countryDocumentIds.filter((id) => input.amounts?.[id] == null),
			),
			isRequired: false,
			table: schema.reportingCampaignCountryThresholds,
		});

		return { subjectId: input.id, successMessage: t("Saved.") };
	},
});
