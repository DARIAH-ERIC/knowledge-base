import { randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { db } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { makeUser } from "@/test/lib/seed-relations";

vi.mock("next-intl/server", () => {
	return {
		getLocale: vi.fn().mockResolvedValue("en"),
		getExtracted: vi.fn().mockResolvedValue((key: string) => key),
	};
});

vi.mock("@/lib/navigation/navigation", () => {
	return { redirect: vi.fn() };
});

vi.mock("@/lib/server/api-rate-limit", () => {
	return { enforceApiGetRateLimit: vi.fn().mockResolvedValue(null) };
});

vi.mock("@/lib/auth/session", () => {
	return { getApiSession: vi.fn().mockResolvedValue({ session: {}, user: { role: "admin" } }) };
});

const contentBlockEntries = await import("@/app/api/content-block-entries/route");
const articleContributors = await import("@/lib/data/article-contributors");
const contributions = await import("@/lib/data/contributions");
const institutions = await import("@/lib/data/institutions");
const maintenanceEntityOptions = await import("@/lib/data/maintenance-entity-options");
const organisationalUnits = await import("@/lib/data/organisational-units");
const projectPartners = await import("@/lib/data/project-partners");
const relations = await import("@/lib/data/relations");
const services = await import("@/lib/data/services");
const socialMedia = await import("@/lib/data/social-media");
const spotlightArticles = await import("@/lib/data/spotlight-articles");
const unitRelations = await import("@/lib/data/unit-relations");
const users = await import("@/lib/data/users");
const workingGroups = await import("@/lib/data/working-groups");

const admin = makeUser({ role: "admin" });
const page = { limit: 2, offset: 1 };

/**
 * Postgres may return rows which are equal in every sorted column in a different order for each
 * query, so that an entry is on two pages of a list, or on none. Whether it does cannot be tested
 * reliably, so this looks at the queries: the last column a page is sorted by must be unique.
 */
const pageClause = / limit \$\d+ offset \$\d+/g;
const pageClauseInTotalOrder = /"id"(?: asc| desc)? limit \$\d+ offset \$\d+/g;

async function getPageQueries(load: () => Promise<unknown>): Promise<Array<string>> {
	const query = vi.spyOn(db.$client, "query");

	try {
		await load();

		return query.mock.calls
			.map(([config]) => (config as unknown as { text: string }).text)
			.filter((text) => text.search(pageClause) !== -1);
	} finally {
		query.mockRestore();
	}
}

/** Only units which can have a relation to others have options. */
async function getRelatedUnitOptions(): Promise<unknown> {
	const [relation] = await db
		.select({
			statusId: schema.organisationalUnitsAllowedRelations.relationTypeId,
			unitDocumentId: schema.entityVersions.entityId,
		})
		.from(schema.organisationalUnitsAllowedRelations)
		.innerJoin(
			schema.organisationalUnits,
			eq(schema.organisationalUnits.typeId, schema.organisationalUnitsAllowedRelations.unitTypeId),
		)
		.innerJoin(schema.entityVersions, eq(schema.entityVersions.id, schema.organisationalUnits.id))
		.limit(1);
	assert(relation, "no organisational unit found in database — seed one first");

	return unitRelations.getUnitRelationRelatedUnitOptions({ ...page, ...relation });
}

const directions = ["asc", "desc"] as const;

const lists: Array<[name: string, load: () => Promise<unknown>]> = [
	...directions.flatMap((dir): typeof lists => [
		["institutions", () => institutions.getInstitutionsForAdmin(admin, { ...page, dir })],
		["working groups", () => workingGroups.getWorkingGroupsForAdmin(admin, { ...page, dir })],
		...(["title", "publicationDate"] as const).map((sort): (typeof lists)[number] => [
			`spotlight articles by ${sort}`,
			() => spotlightArticles.getSpotlightArticlesForAdmin(admin, { ...page, dir, sort }),
		]),
		...(["name", "type"] as const).map((sort): (typeof lists)[number] => [
			`social media by ${sort}`,
			() => socialMedia.getSocialMediaForAdmin(admin, { ...page, dir, sort }),
		]),
		...(["name", "email", "role", "canManageAdmins", "isEmailVerified"] as const).map(
			(sort): (typeof lists)[number] => [
				`users by ${sort}`,
				() => users.getUsersForAdmin(admin, { ...page, dir, sort }),
			],
		),
		...(
			["projectName", "roleType", "unitName", "unitType", "durationStart", "durationEnd"] as const
		).map((sort): (typeof lists)[number] => [
			`project partners by ${sort}`,
			() => projectPartners.getProjectPartnersForAdmin(admin, { ...page, dir, sort }),
		]),
	]),
	["person options", () => articleContributors.getPersonOptions(page)],
	["person options of relations", () => contributions.getContributionPersonOptions(page)],
	[
		"organisational unit options of relations",
		() =>
			contributions.getContributionOrganisationalUnitOptions({ ...page, roleTypeId: randomUUID() }),
	],
	["country options", () => contributions.getCountryOptions(page)],
	["organisational unit options", () => organisationalUnits.getOrganisationalUnitOptions(page)],
	["project options", () => projectPartners.getProjectOptions(page)],
	["entity options", () => relations.getEntityRelationOptions(page)],
	[
		"entity options of maintenance",
		() => maintenanceEntityOptions.getMaintenanceEntityOptionsForAdmin(admin, page),
	],
	["service options", () => services.getServiceOptionsForAdmin(admin, page)],
	["social media options", () => socialMedia.getSocialMediaOptions(page)],
	["related unit options", getRelatedUnitOptions],
	[
		"content block entries",
		() =>
			contentBlockEntries.GET(
				new NextRequest("https://example.com/api/content-block-entries?type=news&limit=2&offset=1"),
			),
	],
];

describe("lists which are read in pages", () => {
	it.each(lists)("have a total order: %s", async (_name, load) => {
		const queries = await getPageQueries(load);

		expect(queries.length).toBeGreaterThan(0);
		for (const query of queries) {
			const pages = query.match(pageClause) ?? [];
			const pagesInTotalOrder = query.match(pageClauseInTotalOrder) ?? [];
			expect(pagesInTotalOrder, query).toHaveLength(pages.length);
		}
	});
});
