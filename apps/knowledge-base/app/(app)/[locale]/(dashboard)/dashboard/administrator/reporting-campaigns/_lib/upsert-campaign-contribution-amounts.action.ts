"use server";

import * as schema from "@dariah-eric/database/schema";
import { reportingCampaignContributionRoleEnum } from "@dariah-eric/database/schema";
import { getExtracted } from "next-intl/server";

import { checkCampaignEditable } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/campaign-readiness";
import { removeClearedCampaignAmounts } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/remove-cleared-campaign-amounts";
import { UpsertCampaignContributionAmountsActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/upsert-campaign-contribution-amounts.schema";
import { inArray } from "@/lib/db/sql";
import { createMutationAction } from "@/lib/server/create-mutation-action";

export const upsertCampaignContributionAmountsAction = createMutationAction({
	schema: UpsertCampaignContributionAmountsActionInputSchema,
	access: "admin",
	audit: { action: "update", subjectType: "reporting_campaigns" },
	revalidate: "/[locale]/dashboard/administrator/reporting-campaigns",

	preCheck({ input }) {
		return checkCampaignEditable(input.id);
	},

	async mutate(tx, input) {
		const t = await getExtracted();
		const { id, ...amounts } = input;

		for (const roleType of reportingCampaignContributionRoleEnum) {
			const amount = amounts[roleType];
			if (amount == null) {
				continue;
			}

			await tx
				.insert(schema.reportingCampaignContributionAmounts)
				.values({ campaignId: id, roleType, amount })
				.onConflictDoUpdate({
					target: [
						schema.reportingCampaignContributionAmounts.campaignId,
						schema.reportingCampaignContributionAmounts.roleType,
					],
					set: { amount },
				});
		}

		await removeClearedCampaignAmounts(tx, {
			campaignId: input.id,
			cleared: inArray(
				schema.reportingCampaignContributionAmounts.roleType,
				reportingCampaignContributionRoleEnum.filter((key) => amounts[key] == null),
			),
			isRequired: true,
			table: schema.reportingCampaignContributionAmounts,
		});

		return { subjectId: id, successMessage: t("Saved.") };
	},
});
