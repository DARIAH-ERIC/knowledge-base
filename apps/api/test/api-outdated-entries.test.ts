import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { v7 as uuidv7 } from "uuid";
import { describe, expect, it } from "vitest";

import type { Database } from "@/middlewares/db";
import { createTestClient } from "~/test/lib/create-test-client";
import { withTransaction } from "~/test/lib/with-transaction";

/** What has ended must not be returned as if it were current. */

interface Duration {
	start: Date;
	end?: Date;
}

function year(value: number): Date {
	return new Date(Date.UTC(value, 0, 1));
}

const ended: Duration = { start: year(2015), end: year(2020) };
const current: Duration = { start: year(2021) };
const upcoming: Duration = { start: year(2100) };

async function seedPublishedVersion(
	db: Database,
	type: "organisational_units" | "persons" | "projects",
) {
	const [status, entityType] = await Promise.all([
		db.query.entityStatus.findFirst({ columns: { id: true }, where: { type: "published" } }),
		db.query.entityTypes.findFirst({ columns: { id: true }, where: { type } }),
	]);
	assert(status, "No entity status in database.");
	assert(entityType, "No entity type in database.");

	const documentId = uuidv7();
	const id = uuidv7();
	const slug = `outdated-${id}`;
	await db.insert(schema.entities).values({ id: documentId, slug, typeId: entityType.id });
	await db.insert(schema.entityVersions).values({ id, entityId: documentId, statusId: status.id });

	return { documentId, id, slug };
}

type Seeded = Awaited<ReturnType<typeof seedPublishedVersion>>;

async function getDariahEuDocumentId(db: Database): Promise<string> {
	const entity = await db.query.entities.findFirst({
		columns: { id: true },
		where: { slug: "dariah-eu", type: { type: "organisational_units" } },
	});
	assert(entity, "No DARIAH-EU organisational unit in database.");

	return entity.id;
}

async function seedUnit(
	db: Database,
	type: "country" | "institution" | "working_group",
): Promise<Seeded> {
	const unitType = await db.query.organisationalUnitTypes.findFirst({
		columns: { id: true },
		where: { type },
	});
	assert(unitType, "No organisational unit type in database.");

	const unit = await seedPublishedVersion(db, "organisational_units");
	await db
		.insert(schema.organisationalUnits)
		.values({ id: unit.id, name: `Unit ${unit.id}`, typeId: unitType.id });

	return unit;
}

async function seedRelation(
	db: Database,
	unitDocumentId: string,
	relation: (typeof schema.organisationalUnitStatusEnum)[number],
	relatedUnitDocumentId: string,
	duration: Duration,
): Promise<void> {
	const status = await db.query.organisationalUnitStatus.findFirst({
		columns: { id: true },
		where: { status: relation },
	});
	assert(status, "No organisational unit status in database.");

	await db
		.insert(schema.organisationalUnitsRelations)
		.values({ unitDocumentId, relatedUnitDocumentId, status: status.id, duration });
}

/** Seeds a website for each duration, and returns their ids and urls. */
async function seedWebsites(db: Database, durations: Array<Duration | null>) {
	const type = await db.query.socialMediaTypes.findFirst({
		columns: { id: true },
		where: { type: "website" },
	});
	assert(type, "No social media type in database.");

	const websites = durations.map((duration) => {
		const id = uuidv7();
		return { id, name: "Website", url: `https://${id}.example.com`, duration, typeId: type.id };
	});
	await db.insert(schema.socialMedia).values(websites);

	return websites;
}

async function seedUnitWebsites(db: Database, unit: Seeded, durations: Array<Duration | null>) {
	const websites = await seedWebsites(db, durations);
	await db.insert(schema.organisationalUnitsToSocialMedia).values(
		websites.map((website, position) => {
			return { organisationalUnitId: unit.id, socialMediaId: website.id, position };
		}),
	);
	return websites.map((website) => website.url);
}

function getUrls(socialMedia: Array<{ url: string }>): Array<string> {
	return socialMedia.map((item) => item.url);
}

describe("social media whose duration has ended", () => {
	/** A project of DARIAH-EU which is coordinated by an institution. */
	async function seedProject(db: Database) {
		const [scope, roles, dariahEuDocumentId] = await Promise.all([
			db.query.projectScopes.findFirst({ columns: { id: true } }),
			db.query.projectRoles.findMany({ columns: { id: true, role: true } }),
			getDariahEuDocumentId(db),
		]);
		assert(scope, "No project scope in database.");
		const participant = roles.find((role) => role.role === "participant");
		const coordinator = roles.find((role) => role.role === "coordinator");
		assert(participant, "No participant role in database.");
		assert(coordinator, "No coordinator role in database.");

		const project = await seedPublishedVersion(db, "projects");
		await db.insert(schema.projects).values({
			id: project.id,
			name: `Project ${project.id}`,
			summary: "Summary",
			duration: current,
			scopeId: scope.id,
		});

		const institution = await seedUnit(db, "institution");
		await db.insert(schema.projectsToOrganisationalUnits).values([
			{
				projectDocumentId: project.documentId,
				unitDocumentId: dariahEuDocumentId,
				roleId: participant.id,
			},
			{
				projectDocumentId: project.documentId,
				unitDocumentId: institution.documentId,
				roleId: coordinator.id,
			},
		]);

		// The last one is placed before the others, to notice when the position is not respected.
		const websites = await seedWebsites(db, [ended, current, null]);
		await db.insert(schema.projectsToSocialMedia).values(
			websites.map((website, index) => {
				return { projectId: project.id, socialMediaId: website.id, position: 2 - index };
			}),
		);
		const [, currentUrl, undatedUrl] = websites.map((website) => website.url);
		const [, partnerUrl] = await seedUnitWebsites(db, institution, [ended, current]);

		return { institution, partnerUrl, project, urls: [undatedUrl, currentUrl] };
	}

	it.each(["projects", "dariah-projects"] as const)("is left out of %s", async (path) => {
		await withTransaction(async (db) => {
			const { institution, partnerUrl, project, urls } = await seedProject(db);
			const client = createTestClient(db)[path];

			const list = await client.$get({ query: { limit: "100" } });
			expect(list.status).toBe(200);
			const { data } = (await list.json()) as {
				data: Array<{ id: string; socialMedia: Array<{ url: string }> }>;
			};
			const listed = data.find((item) => item.id === project.id);
			assert(listed, "The project is not in the list.");
			expect.soft(getUrls(listed.socialMedia)).toEqual(urls);

			const responses = [
				await client[":id"].$get({ param: { id: project.id } }),
				await client.slugs[":slug"].$get({ param: { slug: project.slug } }),
			];
			for (const response of responses) {
				expect(response.status).toBe(200);
				const item = (await response.json()) as unknown as {
					socialMedia: Array<{ url: string }>;
					partners?: Array<{ name: string; socialMedia: Array<{ url: string }> }>;
					coordinators?: Array<{ name: string; socialMedia: Array<{ url: string }> }>;
				};
				expect.soft(getUrls(item.socialMedia)).toEqual(urls);

				const partner = (item.partners ?? item.coordinators)?.find(
					(unit) => unit.name === `Unit ${institution.id}`,
				);
				assert(partner, "The coordinating institution is missing.");
				expect.soft(getUrls(partner.socialMedia)).toEqual([partnerUrl]);
			}
		});
	});

	it("is not used as the website of a partner institution", async () => {
		await withTransaction(async (db) => {
			const dariahEuDocumentId = await getDariahEuDocumentId(db);
			const country = await seedUnit(db, "country");
			await seedRelation(db, country.documentId, "is_member_of", dariahEuDocumentId, current);

			const moved = await seedUnit(db, "institution");
			const closed = await seedUnit(db, "institution");
			for (const { documentId } of [moved, closed]) {
				await seedRelation(db, documentId, "is_located_in", country.documentId, current);
				await seedRelation(
					db,
					documentId,
					"is_partner_institution_of",
					dariahEuDocumentId,
					current,
				);
			}
			const [, newUrl] = await seedUnitWebsites(db, moved, [ended, current]);
			await seedUnitWebsites(db, closed, [ended]);

			const response = await createTestClient(db)["members-partners"][":id"].$get({
				param: { id: country.id },
			});
			expect(response.status).toBe(200);
			const { institutions } = (await response.json()) as unknown as {
				institutions: Array<{ slug: string; website: string | null }>;
			};
			const websites = new Map(institutions.map((item) => [item.slug, item.website]));

			expect.soft(websites.get(moved.slug)).toBe(newUrl);
			expect.soft(websites.get(closed.slug)).toBeNull();
		});
	});
});

describe("working groups which ended and were renewed", () => {
	async function seedWorkingGroup(db: Database, durations: Array<Duration>): Promise<Seeded> {
		const workingGroup = await seedUnit(db, "working_group");
		const dariahEuDocumentId = await getDariahEuDocumentId(db);
		for (const duration of durations) {
			await seedRelation(db, workingGroup.documentId, "is_part_of", dariahEuDocumentId, duration);
		}
		return workingGroup;
	}

	async function seedChair(db: Database, unit: Seeded, duration: Duration): Promise<string> {
		const role = await db.query.personRoleTypes.findFirst({
			columns: { id: true },
			where: { type: "is_chair_of" },
		});
		assert(role, "No person role type in database.");

		const person = await seedPublishedVersion(db, "persons");
		await db
			.insert(schema.persons)
			.values({ id: person.id, name: `Person ${person.id}`, sortName: `Person ${person.id}` });
		await db.insert(schema.personsToOrganisationalUnits).values({
			personDocumentId: person.documentId,
			organisationalUnitDocumentId: unit.documentId,
			roleTypeId: role.id,
			duration,
		});

		return person.slug;
	}

	async function getStatuses(db: Database, workingGroup: Seeded): Promise<Array<string>> {
		const statuses: Array<string> = [];
		for (const status of ["active", "inactive"] as const) {
			const limit = 100;
			const response = await createTestClient(db)["working-groups"].$get({
				query: { limit: String(limit), status },
			});
			expect(response.status).toBe(200);
			const { data, total } = await response.json();
			// Otherwise the group could be on the next page, and the total could not be compared.
			assert(data.length < limit, "Too many working groups in database.");
			expect(total).toBe(data.length);
			if (data.some((item) => item.id === workingGroup.id)) {
				statuses.push(status);
			}
		}
		return statuses;
	}

	it.each([
		["active when renewed", [ended, current], ["active"]],
		["inactive when it ended for good", [ended], ["inactive"]],
		["inactive until it is renewed", [ended, upcoming], ["inactive"]],
		["neither before it starts for the first time", [upcoming], []],
	])("lists a group as %s", async (_name, durations, expected) => {
		await withTransaction(async (db) => {
			const workingGroup = await seedWorkingGroup(db, durations);

			expect(await getStatuses(db, workingGroup)).toEqual(expected);
		});
	});

	async function getChairs(db: Database, workingGroup: Seeded): Promise<Array<Array<string>>> {
		const client = createTestClient(db)["working-groups"];
		const responses = [
			await client[":id"].$get({ param: { id: workingGroup.id } }),
			await client.slugs[":slug"].$get({ param: { slug: workingGroup.slug } }),
		];
		return Promise.all(
			responses.map(async (response) => {
				expect(response.status).toBe(200);
				const { chairs } = (await response.json()) as unknown as {
					chairs: Array<{ slug: string }>;
				};
				return chairs.map((chair) => chair.slug);
			}),
		);
	}

	it("returns only the current chairs of a renewed group", async () => {
		await withTransaction(async (db) => {
			const workingGroup = await seedWorkingGroup(db, [ended, current]);
			await seedChair(db, workingGroup, ended);
			// Remained chair during the break, and for the first year after it.
			await seedChair(db, workingGroup, { start: year(2018), end: year(2022) });
			const chair = await seedChair(db, workingGroup, current);

			expect(await getChairs(db, workingGroup)).toEqual([[chair], [chair]]);
		});
	});

	it("returns only the last chairs of a group which ended twice", async () => {
		await withTransaction(async (db) => {
			const again: Duration = { start: year(2021), end: year(2023) };
			const workingGroup = await seedWorkingGroup(db, [ended, again]);
			await seedChair(db, workingGroup, ended);
			const chair = await seedChair(db, workingGroup, again);

			expect(await getChairs(db, workingGroup)).toEqual([[chair], [chair]]);
		});
	});

	it("returns the last chairs of a group until it is renewed", async () => {
		await withTransaction(async (db) => {
			const workingGroup = await seedWorkingGroup(db, [ended, upcoming]);
			const chair = await seedChair(db, workingGroup, ended);

			expect(await getChairs(db, workingGroup)).toEqual([[chair], [chair]]);
		});
	});
});
