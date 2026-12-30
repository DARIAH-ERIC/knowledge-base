import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";

const { currentTx, filters } = vi.hoisted(() => {
	return {
		currentTx: { value: null as Transaction | null },
		/** The `filter_by` of all requests to the search server. */
		filters: [] as Array<string | null>,
	};
});

/** Some queries of the snapshots use `db`, so they only see the seeded data through the transaction. */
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

/** The actual search service with a local server, so the tests cover what is sent. */
vi.mock("@/lib/search", async () => {
	const { createSearchService } = await import("@dariah-eric/search");

	const server = createServer((request, response) => {
		filters.push(new URL(request.url!, "http://localhost").searchParams.get("filter_by"));
		response.writeHead(200, { "content-type": "application/json", connection: "close" });
		response.end(
			JSON.stringify({
				facet_counts: [],
				found: 0,
				hits: [],
				out_of: 0,
				page: 1,
				request_params: { collection_name: "resources", per_page: 20, q: "*" },
				search_time_ms: 1,
			}),
		);
	});
	await new Promise<void>((resolve) => {
		server.listen(0, "127.0.0.1", resolve);
	});
	server.unref();

	return {
		search: createSearchService({
			apiKey: "key",
			collections: { resources: "resources", website: "website" },
			nodes: [
				{ host: "127.0.0.1", port: (server.address() as AddressInfo).port, protocol: "http" },
			],
		}),
	};
});

const { createPublishedDocument } = await import("@/lib/data/entity-lifecycle");
const { getResourceRelationOptionsByIds } = await import("@/lib/data/relations");
const { refreshCountryExternalResourceSnapshot, refreshWorkingGroupExternalResourceSnapshot } =
	await import("@/lib/data/report-marketplace-resources");
const { max } = await import("@/lib/db/sql");
const { withTransaction } = await import("@/test/lib/with-transaction");

beforeEach(() => {
	filters.length = 0;
});

async function withCurrentTransaction(fn: (tx: Transaction) => Promise<void>): Promise<void> {
	await withTransaction(async (tx) => {
		currentTx.value = tx;
		try {
			await fn(tx);
		} finally {
			currentTx.value = null;
		}
	});
}

async function seedUnit(
	tx: Transaction,
	type: "country" | "national_consortium" | "working_group",
	slug = `test-${randomUUID()}`,
): Promise<string> {
	const [entityType, unitType] = await Promise.all([
		tx.query.entityTypes.findFirst({
			where: { type: "organisational_units" },
			columns: { id: true },
		}),
		tx.query.organisationalUnitTypes.findFirst({ where: { type }, columns: { id: true } }),
	]);
	assert(entityType);
	assert(unitType);

	const { documentId, versionId } = await createPublishedDocument(tx, entityType.id, slug);
	await tx
		.insert(schema.organisationalUnits)
		.values({ id: versionId, name: slug, typeId: unitType.id });

	return documentId;
}

async function seedCampaign(tx: Transaction): Promise<{ id: string; year: number }> {
	// `reporting_campaigns.year` is unique; one past the highest year in use cannot clash.
	const [latest] = await tx
		.select({ year: max(schema.reportingCampaigns.year) })
		.from(schema.reportingCampaigns);
	const [campaign] = await tx
		.insert(schema.reportingCampaigns)
		.values({ year: (latest?.year ?? 2020) + 1 })
		.returning({ id: schema.reportingCampaigns.id, year: schema.reportingCampaigns.year });
	assert(campaign);

	return campaign;
}

async function getStoredFilter(tx: Transaction, id: string): Promise<string> {
	const snapshot = await tx.query.reportExternalResourceSnapshots.findFirst({
		where: { id },
		columns: { filterBy: true },
	});
	assert(snapshot);

	return snapshot.filterBy;
}

describe("related resources", () => {
	it("searches for ids with special characters", async () => {
		await getResourceRelationOptionsByIds(["hal:a,b", "hal:c] || type:=[service"]);

		expect(filters).toEqual(["id:=[`hal:a,b`, `hal:c] || type:=[service`]"]);
	});

	it("does not search for an id which cannot be escaped", async () => {
		const options = await getResourceRelationOptionsByIds(["hal:a`b"]);

		expect(options).toEqual([]);
		expect(filters).toEqual([]);
	});
});

describe("external resources of country reports", () => {
	async function seedReport(tx: Transaction, consortiumSlug: string | null) {
		const campaign = await seedCampaign(tx);
		const countryDocumentId = await seedUnit(tx, "country");

		if (consortiumSlug != null) {
			const consortiumDocumentId = await seedUnit(tx, "national_consortium", consortiumSlug);
			const status = await tx.query.organisationalUnitStatus.findFirst({
				where: { status: "is_national_consortium_of" },
				columns: { id: true },
			});
			assert(status);
			await tx.insert(schema.organisationalUnitsRelations).values({
				unitDocumentId: consortiumDocumentId,
				relatedUnitDocumentId: countryDocumentId,
				status: status.id,
				duration: { start: new Date(Date.UTC(2000, 0, 1)) },
			});
		}

		const [report] = await tx
			.insert(schema.countryReports)
			.values({ campaignId: campaign.id, countryDocumentId })
			.returning({ id: schema.countryReports.id });
		assert(report);

		return { countryReportId: report.id, year: campaign.year };
	}

	it("searches by consortium, and stores the filter which was sent", async () => {
		await withCurrentTransaction(async (tx) => {
			const slug = `test-${randomUUID()}`;
			const { countryReportId, year } = await seedReport(tx, slug);

			const resources = await refreshCountryExternalResourceSnapshot(tx, {
				capturedByUserId: null,
				countryReportId,
				section: "country_sshoc_resources",
			});
			const publications = await refreshCountryExternalResourceSnapshot(tx, {
				capturedByUserId: null,
				countryReportId,
				section: "country_zotero_publications",
			});

			expect(filters).toEqual([
				`(source:=\`ssh-open-marketplace\` && type:=[\`software\`, \`training-material\`, \`workflow\`] && national_consortia:=[\`${slug}\`])`,
				`(type:=\`publication\` && source:=\`zotero\` && year:=${String(year)} && national_consortia:=[\`${slug}\`])`,
			]);
			expect([
				await getStoredFilter(tx, resources),
				await getStoredFilter(tx, publications),
			]).toEqual(filters);
		});
	});

	it("does not search without a consortium, and stores that there was none", async () => {
		await withCurrentTransaction(async (tx) => {
			const { countryReportId } = await seedReport(tx, null);

			const id = await refreshCountryExternalResourceSnapshot(tx, {
				capturedByUserId: null,
				countryReportId,
				section: "country_sshoc_resources",
			});

			expect(filters).toEqual([]);
			expect(await getStoredFilter(tx, id)).toContain("national_consortia:=[]");
		});
	});
});

describe("external resources of working group reports", () => {
	async function seedReport(tx: Transaction, slug: string) {
		const campaign = await seedCampaign(tx);
		const workingGroupDocumentId = await seedUnit(tx, "working_group", slug);
		const [report] = await tx
			.insert(schema.workingGroupReports)
			.values({ campaignId: campaign.id, workingGroupDocumentId })
			.returning({ id: schema.workingGroupReports.id });
		assert(report);

		return { workingGroupReportId: report.id, year: campaign.year };
	}

	it("searches by working group, and stores the filter which was sent", async () => {
		await withCurrentTransaction(async (tx) => {
			const slug = `test-${randomUUID()}`;
			const { workingGroupReportId, year } = await seedReport(tx, slug);

			const resources = await refreshWorkingGroupExternalResourceSnapshot(tx, {
				capturedByUserId: null,
				section: "working_group_sshoc_resources",
				workingGroupReportId,
			});
			const publications = await refreshWorkingGroupExternalResourceSnapshot(tx, {
				capturedByUserId: null,
				section: "working_group_zotero_publications",
				workingGroupReportId,
			});

			expect(filters).toEqual([
				`(source:=\`ssh-open-marketplace\` && type:=[\`software\`, \`service\`, \`training-material\`, \`workflow\`] && working_groups:=[\`${slug}\`])`,
				`(type:=\`publication\` && source:=\`zotero\` && year:=${String(year)} && working_groups:=[\`${slug}\`])`,
			]);
			expect([
				await getStoredFilter(tx, resources),
				await getStoredFilter(tx, publications),
			]).toEqual(filters);
		});
	});

	it("does not store a filter for a working group which cannot be escaped", async () => {
		await withCurrentTransaction(async (tx) => {
			const { workingGroupReportId } = await seedReport(tx, `test-\`${randomUUID()}`);

			await expect(
				refreshWorkingGroupExternalResourceSnapshot(tx, {
					capturedByUserId: null,
					section: "working_group_sshoc_resources",
					workingGroupReportId,
				}),
			).rejects.toThrow("backtick");
			expect(filters).toEqual([]);
		});
	});
});
