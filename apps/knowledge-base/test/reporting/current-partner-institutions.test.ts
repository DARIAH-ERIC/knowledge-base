import { randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { describe, expect, it } from "vitest";

import { createPublishedDocument } from "@/lib/data/entity-lifecycle";
import { getCurrentPartnerInstitutions, getDariahEricDocumentId } from "@/lib/data/unit-relations";
import type { Transaction } from "@/lib/db";
import { withTransaction } from "@/test/lib/with-transaction";

const year = 2025;

async function seedUnit(tx: Transaction, type: "country" | "institution"): Promise<string> {
	const [entityType, unitType] = await Promise.all([
		tx.query.entityTypes.findFirst({
			where: { type: "organisational_units" },
			columns: { id: true },
		}),
		tx.query.organisationalUnitTypes.findFirst({ where: { type }, columns: { id: true } }),
	]);
	assert(entityType);
	assert(unitType);

	const slug = `test-${type}-${randomUUID()}`;
	const { documentId, versionId } = await createPublishedDocument(tx, entityType.id, slug);
	await tx
		.insert(schema.organisationalUnits)
		.values({ id: versionId, name: slug, typeId: unitType.id });

	return documentId;
}

async function seedRelation(
	tx: Transaction,
	unitDocumentId: string,
	status: "is_located_in" | "is_partner_institution_of",
	relatedUnitDocumentId: string,
	[start, end]: [start: string, end?: string],
): Promise<void> {
	const row = await tx.query.organisationalUnitStatus.findFirst({
		where: { status },
		columns: { id: true },
	});
	assert(row);

	await tx.insert(schema.organisationalUnitsRelations).values({
		unitDocumentId,
		relatedUnitDocumentId,
		status: row.id,
		duration: { start: new Date(start), ...(end != null ? { end: new Date(end) } : {}) },
	});
}

/**
 * Seeds a partner institution with its locations in the first and the second country, and returns
 * which of the countries report it.
 */
async function getReportingCountries(
	tx: Transaction,
	locations: {
		first?: [start: string, end?: string];
		second?: [start: string, end?: string];
	},
): Promise<Array<string>> {
	const eric = await getDariahEricDocumentId(tx);
	assert(eric);

	const institution = await seedUnit(tx, "institution");
	await seedRelation(tx, institution, "is_partner_institution_of", eric, ["2010-01-01"]);

	const countries: Array<{ documentId: string; name: string }> = [];

	for (const name of ["first", "second"] as const) {
		const documentId = await seedUnit(tx, "country");
		const duration = locations[name];
		if (duration != null) {
			await seedRelation(tx, institution, "is_located_in", documentId, duration);
		}
		countries.push({ documentId, name });
	}

	const reporting: Array<string> = [];

	for (const { documentId, name } of countries) {
		const institutions = await getCurrentPartnerInstitutions(documentId, year, tx);
		if (institutions.some((item) => item.institutionDocumentId === institution)) {
			reporting.push(name);
		}
	}

	return reporting;
}

describe("partner institutions of a country report", () => {
	it("includes an institution whose start date in the country is unknown", async () => {
		await withTransaction(async (tx) => {
			expect(await getReportingCountries(tx, { first: ["1900-01-01"] })).toEqual(["first"]);
		});
	});

	it("only includes an institution which moved before the year in its new country", async () => {
		await withTransaction(async (tx) => {
			expect(
				await getReportingCountries(tx, {
					first: ["2010-01-01", "2018-01-01"],
					second: ["2018-01-01"],
				}),
			).toEqual(["second"]);
		});
	});

	it("only includes an institution which moved after the year in its old country", async () => {
		await withTransaction(async (tx) => {
			expect(
				await getReportingCountries(tx, {
					first: ["2010-01-01", "2026-01-01"],
					second: ["2026-01-01"],
				}),
			).toEqual(["first"]);
		});
	});

	it("includes an institution which moved during the year in both countries", async () => {
		await withTransaction(async (tx) => {
			expect(
				await getReportingCountries(tx, {
					first: ["2010-01-01", "2025-06-01"],
					second: ["2025-06-01"],
				}),
			).toEqual(["first", "second"]);
		});
	});

	/** Institutions which coordinators add are located in the country from that day. */
	it("includes an institution which was only added after the year", async () => {
		await withTransaction(async (tx) => {
			expect(await getReportingCountries(tx, { first: ["2026-02-01"] })).toEqual(["first"]);
		});
	});
});
