"use server";

import * as schema from "@dariah-eric/database/schema";
import { reportingCampaignEventTypeEnum } from "@dariah-eric/database/schema";
import { getExtracted } from "next-intl/server";

import { checkCampaignEditable } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/campaign-readiness";
import { removeClearedCampaignAmounts } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/remove-cleared-campaign-amounts";
import { UpsertCampaignEventAmountsActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/upsert-campaign-event-amounts.schema";
import { inArray } from "@/lib/db/sql";
import { createMutationAction } from "@/lib/server/create-mutation-action";

export const upsertCampaignEventAmountsAction = createMutationAction({
	schema: UpsertCampaignEventAmountsActionInputSchema,
	access: "admin",
	audit: { action: "update", subjectType: "reporting_campaigns" },
	revalidate: "/[locale]/dashboard/administrator/reporting-campaigns",

	preCheck({ input }) {
		return checkCampaignEditable(input.id);
	},

	async mutate(tx, input) {
		const t = await getExtracted();
		const { id, ...amounts } = input;

		for (const eventType of reportingCampaignEventTypeEnum) {
			const amount = amounts[eventType];
			if (amount == null) {
				continue;
			}

			await tx
				.insert(schema.reportingCampaignEventAmounts)
				.values({ campaignId: id, eventType, amount })
				.onConflictDoUpdate({
					target: [
						schema.reportingCampaignEventAmounts.campaignId,
						schema.reportingCampaignEventAmounts.eventType,
					],
					set: { amount },
				});
		}

		await removeClearedCampaignAmounts(tx, {
			campaignId: input.id,
			cleared: inArray(
				schema.reportingCampaignEventAmounts.eventType,
				reportingCampaignEventTypeEnum.filter((key) => amounts[key] == null),
			),
			isRequired: true,
			table: schema.reportingCampaignEventAmounts,
		});

		return { subjectId: id, successMessage: t("Saved.") };
	},
});
