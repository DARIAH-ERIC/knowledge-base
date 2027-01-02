import * as schema from "@dariah-eric/database/schema";

import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";

export type ReportResource =
	| { type: "country_report"; id: string }
	| { type: "working_group_report"; id: string };

export interface LockedReport {
	status: (typeof schema.reportStatusEnum)[number];
	campaignStatus: (typeof schema.reportingCampaignStatusEnum)[number];
}

/**
 * Locks a report and its campaign until the transaction ends, and returns their current status. Use
 * it in a mutation which is only allowed in a certain status: the report can not be submitted, nor
 * the campaign closed, before the mutation is committed.
 *
 * Two statements, because the two rows take different locks: edits of other reports in the campaign
 * are not blocked. `no key update` does not block comments and other rows which only reference the
 * report.
 */
export async function lockReport(
	tx: Transaction,
	resource: ReportResource,
): Promise<LockedReport | null> {
	const table =
		resource.type === "country_report" ? schema.countryReports : schema.workingGroupReports;

	const [campaign] = await tx
		.select({ status: schema.reportingCampaigns.status })
		.from(schema.reportingCampaigns)
		.innerJoin(table, eq(table.campaignId, schema.reportingCampaigns.id))
		.where(eq(table.id, resource.id))
		.for("share", { of: schema.reportingCampaigns });

	const [report] = await tx
		.select({ status: table.status })
		.from(table)
		.where(eq(table.id, resource.id))
		.for("no key update");

	if (campaign == null || report == null) {
		return null;
	}

	return { status: report.status, campaignStatus: campaign.status };
}
