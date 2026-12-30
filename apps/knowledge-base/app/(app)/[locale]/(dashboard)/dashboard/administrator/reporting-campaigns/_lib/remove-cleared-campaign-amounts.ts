import type * as schema from "@dariah-eric/database/schema";

import type { Transaction } from "@/lib/db";
import { type SQL, and, eq } from "@/lib/db/sql";
import { UserFacingError } from "@/lib/user-facing-error";

type CampaignAmountsTable =
	| typeof schema.reportingCampaignContributionAmounts
	| typeof schema.reportingCampaignCountryThresholds
	| typeof schema.reportingCampaignEventAmounts
	| typeof schema.reportingCampaignServiceSizes
	| typeof schema.reportingCampaignSocialMediaAmounts;

interface RemoveClearedCampaignAmountsParams {
	campaignId: string;
	/** Matches the amounts whose field was submitted empty. */
	cleared: SQL;
	/** A campaign can only be opened with all required amounts, so they are kept while it is open. */
	isRequired: boolean;
	table: CampaignAmountsTable;
}

export async function removeClearedCampaignAmounts(
	tx: Transaction,
	params: RemoveClearedCampaignAmountsParams,
): Promise<void> {
	const { campaignId, cleared, isRequired, table } = params;

	const removed = await tx
		.delete(table)
		.where(and(eq(table.campaignId, campaignId), cleared))
		.returning({ id: table.id });

	if (!isRequired || removed.length === 0) {
		return;
	}

	const campaign = await tx.query.reportingCampaigns.findFirst({
		where: { id: campaignId },
		columns: { status: true },
	});

	if (campaign?.status === "open") {
		throw new UserFacingError("campaign-amount-required");
	}
}
