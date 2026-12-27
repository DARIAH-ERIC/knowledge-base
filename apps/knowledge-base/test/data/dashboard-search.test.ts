import { randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import {
	makeUser,
	seedCampaign,
	seedPersonDocument,
	seedPersonRelation,
	seedUnit,
} from "@/test/lib/seed-relations";
import { withTransaction } from "@/test/lib/with-transaction";

/** Routes the shared `db` to the test's transaction, so everything is rolled back with it. */
const { currentTx } = vi.hoisted(() => {
	const currentTx: { value: Transaction | null } = { value: null };
	return { currentTx };
});

vi.mock("@/lib/db", async (importOriginal) => {
	const actual = await importOriginal<typeof DbModule>();
	const db = new Proxy(actual.db, {
		get(target, property) {
			const executor = currentTx.value ?? target;
			const value: unknown = Reflect.get(executor, property);
			return typeof value === "function"
				? (value as (...args: Array<unknown>) => unknown).bind(executor)
				: value;
		},
	});
	return { ...actual, db };
});

vi.mock("next-intl/server", () => {
	return {
		getLocale: vi.fn().mockResolvedValue("en"),
		getExtracted: vi.fn().mockResolvedValue((key: string) => key),
	};
});

vi.mock("@/lib/navigation/navigation", () => {
	return { redirect: vi.fn() };
});

const { searchDashboard } = await import("@/lib/data/dashboard-search");

interface Reports {
	countryReportId: string;
	workingGroupReportId: string;
	personDocumentId: string;
	/** Part of both names, so that nothing else in the database is found. */
	key: string;
	year: number;
}

/** A country and a working group with a report each, and someone who is responsible for both. */
async function withReports(fn: (reports: Reports) => Promise<void>): Promise<void> {
	await withTransaction(async (tx) => {
		currentTx.value = tx;

		try {
			const key = randomUUID().slice(0, 8);
			const countryDocumentId = await seedUnit(tx, "country");
			const workingGroupDocumentId = await seedUnit(tx, "working_group");

			for (const [documentId, name, acronym] of [
				[countryDocumentId, `Łotwa ${key}`, null],
				[workingGroupDocumentId, `Culture & Innovation ${key}`, `QX${key}`],
			] as const) {
				const version = await tx.query.entityVersions.findFirst({
					where: { entityId: documentId },
					columns: { id: true },
				});
				assert(version);
				await tx
					.update(schema.organisationalUnits)
					.set({ name, acronym })
					.where(eq(schema.organisationalUnits.id, version.id));
			}

			const personDocumentId = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId,
				organisationalUnitDocumentId: countryDocumentId,
				role: "national_coordinator",
			});
			await seedPersonRelation(tx, {
				personDocumentId,
				organisationalUnitDocumentId: workingGroupDocumentId,
				role: "is_chair_of",
			});

			const campaignId = await seedCampaign(tx);
			const campaign = await tx.query.reportingCampaigns.findFirst({
				where: { id: campaignId },
				columns: { year: true },
			});
			const [countryReport] = await tx
				.insert(schema.countryReports)
				.values({ campaignId, countryDocumentId })
				.returning({ id: schema.countryReports.id });
			const [workingGroupReport] = await tx
				.insert(schema.workingGroupReports)
				.values({ campaignId, workingGroupDocumentId })
				.returning({ id: schema.workingGroupReports.id });
			assert(campaign);
			assert(countryReport);
			assert(workingGroupReport);

			await fn({
				countryReportId: countryReport.id,
				workingGroupReportId: workingGroupReport.id,
				personDocumentId,
				key,
				year: campaign.year,
			});
		} finally {
			currentTx.value = null;
		}
	});
}

describe.each(["admin", "user"] as const)("searchDashboard for reports as %s", (role) => {
	async function search(reports: Reports, query: string): Promise<Array<string>> {
		const user = makeUser({
			role,
			personDocumentId: role === "admin" ? null : reports.personDocumentId,
		});
		const items = await searchDashboard(user, { limit: 20, query });

		return items.filter((item) => item.type === "report").map((item) => item.id);
	}

	it("finds a report by the label it is listed with", async () => {
		await withReports(async (reports) => {
			const { countryReportId, key, workingGroupReportId, year } = reports;

			expect(await search(reports, `Łotwa ${key} ${String(year)}`)).toEqual([countryReportId]);
			expect(await search(reports, `Culture & Innovation ${key} ${String(year)}`)).toEqual([
				workingGroupReportId,
			]);
		});
	});

	it("finds a report without accents, and with terms in another order", async () => {
		await withReports(async (reports) => {
			const { countryReportId, key, workingGroupReportId } = reports;

			expect(await search(reports, `${key} lotwa`)).toEqual([countryReportId]);
			expect(await search(reports, `innovation ${key} culture`)).toEqual([workingGroupReportId]);
		});
	});

	it("finds a report by the acronym of its working group", async () => {
		await withReports(async (reports) => {
			expect(await search(reports, `qx${reports.key}`)).toEqual([reports.workingGroupReportId]);
		});
	});

	it("finds the reports of a year", async () => {
		await withReports(async (reports) => {
			const { countryReportId, workingGroupReportId, year } = reports;

			expect(await search(reports, String(year))).toEqual(
				expect.arrayContaining([countryReportId, workingGroupReportId]),
			);
		});
	});

	it("does not find a report of another year", async () => {
		await withReports(async (reports) => {
			expect(await search(reports, `${reports.key} ${String(reports.year + 1)}`)).toEqual([]);
		});
	});
});

describe("searchDashboard as someone without a report", () => {
	it("finds nothing", async () => {
		await withReports(async ({ key }) => {
			const user = makeUser({ role: "user", personDocumentId: randomUUID() });

			expect(await searchDashboard(user, { limit: 20, query: key })).toEqual([]);
		});
	});
});
