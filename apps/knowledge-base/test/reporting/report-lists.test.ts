import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { describe, expect, it, vi } from "vitest";

import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import {
	ENDED_DURATION,
	getOrSeedJrc,
	makeUser,
	seedCampaign,
	seedPersonDocument,
	seedPersonRelation,
	seedUnit,
} from "@/test/lib/seed-relations";
import { withTransaction } from "@/test/lib/with-transaction";

// `lib/data/reporting` imports the permission checks, which import Next-runtime modules that don't
// load outside a request. Neither is reached by the list queries.
vi.mock("@/lib/navigation/navigation", () => {
	return { redirect: () => undefined };
});
vi.mock("next-intl/server", () => {
	return { getLocale: () => Promise.resolve("en") };
});

const { can } = await import("@/lib/auth/permissions");
const { getUserAllCountryReports, getUserAllWorkingGroupReports, getUserReportingScope } =
	await import("@/lib/data/reporting");

async function seedWorkingGroupReport(
	tx: Transaction,
	campaignId: string,
	workingGroupDocumentId: string,
): Promise<string> {
	const [report] = await tx
		.insert(schema.workingGroupReports)
		.values({ campaignId, workingGroupDocumentId })
		.returning({ id: schema.workingGroupReports.id });
	assert(report);
	return report.id;
}

async function seedCountryReport(
	tx: Transaction,
	campaignId: string,
	countryDocumentId: string,
): Promise<string> {
	const [report] = await tx
		.insert(schema.countryReports)
		.values({ campaignId, countryDocumentId })
		.returning({ id: schema.countryReports.id });
	assert(report);
	return report.id;
}

describe("report lists only show reports the user can open", () => {
	it("country reports: current role holders see them, former role holders do not", async () => {
		await withTransaction(async (tx) => {
			const country = await seedUnit(tx, "country");
			const campaignId = await seedCampaign(tx);
			const reportId = await seedCountryReport(tx, campaignId, country);
			const resource = { type: "country_report", id: reportId } as const;

			const current = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: current,
				organisationalUnitDocumentId: country,
				role: "national_coordinator",
			});
			const former = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: former,
				organisationalUnitDocumentId: country,
				role: "national_coordinator",
				duration: ENDED_DURATION,
			});

			const currentUser = makeUser({ personDocumentId: current });
			const formerUser = makeUser({ personDocumentId: former });

			const currentReports = await getUserAllCountryReports(currentUser, tx);
			expect(currentReports.map((report) => report.reportId)).toContain(reportId);
			expect(await can(currentUser, "read", resource, tx)).toBe(true);

			const formerReports = await getUserAllCountryReports(formerUser, tx);
			expect(formerReports.map((report) => report.reportId)).not.toContain(reportId);
			expect(await can(formerUser, "read", resource, tx)).toBe(false);
		});
	});

	it("country reports: a role holder still sees them on the last day of the role", async () => {
		await withTransaction(async (tx) => {
			const country = await seedUnit(tx, "country");
			const campaignId = await seedCampaign(tx);
			const reportId = await seedCountryReport(tx, campaignId, country);
			const resource = { type: "country_report", id: reportId } as const;

			// The date picker stores the end as midnight utc at the start of that day.
			const today = new Date();
			today.setUTCHours(0, 0, 0, 0);
			const yesterday = new Date(today);
			yesterday.setUTCDate(yesterday.getUTCDate() - 1);

			for (const [end, isCurrent] of [
				[today, true],
				[yesterday, false],
			] as const) {
				const personDocumentId = await seedPersonDocument(tx);
				await seedPersonRelation(tx, {
					personDocumentId,
					organisationalUnitDocumentId: country,
					role: "national_coordinator",
					duration: { start: ENDED_DURATION.start, end },
				});
				const user = makeUser({ personDocumentId });
				const reports = await getUserAllCountryReports(user, tx);

				expect(reports.some((report) => report.reportId === reportId)).toBe(isCurrent);
				expect(await can(user, "read", resource, tx)).toBe(isCurrent);
			}
		});
	});

	it("working group reports: current chairs and members see them, former chairs do not", async () => {
		await withTransaction(async (tx) => {
			const wg = await seedUnit(tx, "working_group");
			const campaignId = await seedCampaign(tx);
			const reportId = await seedWorkingGroupReport(tx, campaignId, wg);
			const resource = { type: "working_group_report", id: reportId } as const;

			const chair = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: chair,
				organisationalUnitDocumentId: wg,
				role: "is_chair_of",
			});
			const member = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: member,
				organisationalUnitDocumentId: wg,
				role: "is_member_of",
			});
			const formerChair = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: formerChair,
				organisationalUnitDocumentId: wg,
				role: "is_chair_of",
				duration: ENDED_DURATION,
			});

			for (const personDocumentId of [chair, member]) {
				const user = makeUser({ personDocumentId });
				const reports = await getUserAllWorkingGroupReports(user, tx);
				const report = reports.find((item) => item.reportId === reportId);
				expect(report).toBeDefined();
				expect(report?.isReadOnly).toBe(false);
				expect(await can(user, "update", resource, tx)).toBe(true);
			}

			const formerUser = makeUser({ personDocumentId: formerChair });
			const formerReports = await getUserAllWorkingGroupReports(formerUser, tx);
			expect(formerReports.map((report) => report.reportId)).not.toContain(reportId);
			expect(await can(formerUser, "read", resource, tx)).toBe(false);
		});
	});

	it("working group reports: a former JRC member no longer sees other groups' reports", async () => {
		await withTransaction(async (tx) => {
			const jrc = await getOrSeedJrc(tx);
			const wg = await seedUnit(tx, "working_group");
			const campaignId = await seedCampaign(tx);
			const reportId = await seedWorkingGroupReport(tx, campaignId, wg);

			const current = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: current,
				organisationalUnitDocumentId: jrc,
				role: "is_member_of",
			});
			const former = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: former,
				organisationalUnitDocumentId: jrc,
				role: "is_member_of",
				duration: ENDED_DURATION,
			});

			const currentReports = await getUserAllWorkingGroupReports(
				makeUser({ personDocumentId: current }),
				tx,
			);
			const report = currentReports.find((item) => item.reportId === reportId);
			expect(report?.isReadOnly).toBe(true);

			const formerReports = await getUserAllWorkingGroupReports(
				makeUser({ personDocumentId: former }),
				tx,
			);
			expect(formerReports.map((item) => item.reportId)).not.toContain(reportId);
		});
	});

	it("current campaign overview: shows reports for current roles only, members included", async () => {
		await withTransaction(async (tx) => {
			// The overview reads the one open campaign: close any others so ours is it.
			await tx
				.update(schema.reportingCampaigns)
				.set({ status: "closed" })
				.where(eq(schema.reportingCampaigns.status, "open"));

			const wg = await seedUnit(tx, "working_group");
			const country = await seedUnit(tx, "country");
			const campaignId = await seedCampaign(tx);
			const wgReportId = await seedWorkingGroupReport(tx, campaignId, wg);
			const countryReportId = await seedCountryReport(tx, campaignId, country);

			const member = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: member,
				organisationalUnitDocumentId: wg,
				role: "is_member_of",
			});
			await seedPersonRelation(tx, {
				personDocumentId: member,
				organisationalUnitDocumentId: country,
				role: "national_representative",
				duration: ENDED_DURATION,
			});

			const scope = await getUserReportingScope(makeUser({ personDocumentId: member }), tx);

			const wgItem = scope.workingGroupReports.find((item) => item.reportId === wgReportId);
			expect(wgItem).toBeDefined();
			expect(wgItem?.canConfirm).toBe(false);
			expect(scope.countryReports.map((item) => item.reportId)).not.toContain(countryReportId);
		});
	});
});
