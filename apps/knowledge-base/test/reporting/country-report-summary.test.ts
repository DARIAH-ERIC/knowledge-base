import { randomBytes, randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";
import { describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { entityTypeId, makeUser, orgUnitTypeId } from "@/test/lib/seed-relations";
import { withTransaction } from "@/test/lib/with-transaction";

/** Routes the shared `db` to the test's transaction, so everything is rolled back with it. */
const { currentTx, currentUser } = vi.hoisted(() => {
	const currentTx: { value: Transaction | null } = { value: null };
	const currentUser: { value: User | null } = { value: null };
	return { currentTx, currentUser };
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

vi.mock("@/lib/auth/session", () => {
	const session = () =>
		Promise.resolve({
			user: currentUser.value,
			realUser: currentUser.value,
			isImpersonating: false,
		});
	return { assertAuthenticated: session, assertAdmin: session };
});

vi.mock("next/server", () => {
	return { after: vi.fn() };
});

vi.mock("next/cache", () => {
	return { revalidatePath: vi.fn() };
});

vi.mock("next-intl/server", () => {
	return {
		getLocale: vi.fn().mockResolvedValue("en"),
		getExtracted: vi.fn().mockResolvedValue((key: string) => key),
	};
});

vi.mock("@dariah-eric/next-lib/rate-limiter", () => {
	return { globalPostRequestRateLimit: vi.fn().mockResolvedValue(true) };
});

vi.mock("@/lib/navigation/navigation", () => {
	return { redirect: vi.fn() };
});

const { deleteCountryReportAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/country-reports/_lib/delete-country-report.action");
const { getCountryReportDataForUser } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/reporting/country-reports/_lib/get-country-report-summary-data");
const { createPublishedDocument } = await import("@/lib/data/entity-lifecycle");

async function withDb(fn: (tx: Transaction) => Promise<void>): Promise<void> {
	await withTransaction(async (tx) => {
		currentTx.value = tx;
		try {
			await fn(tx);
		} finally {
			currentTx.value = null;
		}
	});
}

async function seedAdmin(tx: Transaction): Promise<User> {
	const [user] = await tx
		.insert(schema.users)
		.values({
			email: `${randomUUID()}@example.org`,
			name: "Admin",
			passwordHash: "not-a-real-hash",
			twoFactorRecoveryCode: randomBytes(16),
			role: "admin",
		})
		.returning({ id: schema.users.id });
	assert(user);

	return { ...makeUser({ role: "admin" }), id: user.id };
}

async function seedCountryReport(tx: Transaction): Promise<{ campaignId: string; id: string }> {
	const { documentId, versionId } = await createPublishedDocument(
		tx,
		await entityTypeId(tx, "organisational_units"),
		`country-${randomUUID()}`,
	);
	await tx.insert(schema.organisationalUnits).values({
		id: versionId,
		name: "Test country",
		typeId: await orgUnitTypeId(tx, "country"),
	});

	const [campaign] = await tx
		.insert(schema.reportingCampaigns)
		.values({ year: 2_000_000 + Math.floor(Math.random() * 1_000_000), status: "open" })
		.returning({ id: schema.reportingCampaigns.id });
	assert(campaign);

	const [report] = await tx
		.insert(schema.countryReports)
		.values({ campaignId: campaign.id, countryDocumentId: documentId })
		.returning({ id: schema.countryReports.id });
	assert(report);

	return { campaignId: campaign.id, id: report.id };
}

async function addService(
	tx: Transaction,
	countryReportId: string,
	type: (typeof schema.serviceTypesEnum)[number],
): Promise<string> {
	const [serviceType, serviceStatus] = await Promise.all([
		tx.query.serviceTypes.findFirst({ where: { type }, columns: { id: true } }),
		tx.query.serviceStatuses.findFirst({ where: { status: "live" }, columns: { id: true } }),
	]);
	assert(serviceType);
	assert(serviceStatus);

	const [service] = await tx
		.insert(schema.services)
		.values({ name: `Test ${type}`, typeId: serviceType.id, statusId: serviceStatus.id })
		.returning({ id: schema.services.id });
	assert(service);
	await tx.insert(schema.countryReportServices).values({ countryReportId, serviceId: service.id });

	return service.id;
}

describe("operational cost of a country report", () => {
	it("counts a core service without any metrics", async () => {
		await withDb(async (tx) => {
			const user = await seedAdmin(tx);
			const report = await seedCountryReport(tx);
			await tx.insert(schema.reportingCampaignServiceSizes).values([
				{ campaignId: report.campaignId, serviceSize: "small", visitsThreshold: 0, amount: 10 },
				{ campaignId: report.campaignId, serviceSize: "core", amount: 500 },
			]);
			const coreServiceId = await addService(tx, report.id, "core");
			// Not counted: there is nothing to size it by.
			await addService(tx, report.id, "community");

			const result = await getCountryReportDataForUser(user, report.id);
			assert(result.status === "ok");

			expect(result.data.summary.services).toEqual([
				expect.objectContaining({ serviceId: coreServiceId, costBucket: "core", kpis: [] }),
			]);
			expect(result.data.summary.operationalCost.total).toBe(500);
		});
	});
});

describe("deleting a country report", () => {
	it("also deletes the captured external resources", async () => {
		await withDb(async (tx) => {
			currentUser.value = await seedAdmin(tx);
			const report = await seedCountryReport(tx);
			await tx.insert(schema.reportExternalResourceSnapshots).values({
				countryReportId: report.id,
				section: schema.reportExternalResourceSnapshotSectionEnum[0],
				filterBy: "",
				actorSlugs: [],
			});

			const state = await deleteCountryReportAction(report.id);

			expect(state.status).toBe("success");
			expect(await tx.query.countryReports.findFirst({ where: { id: report.id } })).toBeUndefined();
		});
	});
});
