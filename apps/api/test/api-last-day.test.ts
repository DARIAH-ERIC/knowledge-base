import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { v7 as uuidv7 } from "uuid";
import { describe, expect, it } from "vitest";

import type { Database } from "@/middlewares/db";
import { createTestClient } from "~/test/lib/create-test-client";
import { withTransaction } from "~/test/lib/with-transaction";

/**
 * Date pickers store an end date as midnight utc at the start of the last day. That day still
 * counts, so whatever ends today is current until the end of the day.
 */

const start = new Date("2020-01-01T00:00:00.000Z");

function getDay(offset: number): Date {
	const day = new Date();
	day.setUTCHours(0, 0, 0, 0);
	day.setUTCDate(day.getUTCDate() + offset);
	return day;
}

const endsToday = { start, end: getDay(0) };
const endedYesterday = { start, end: getDay(-1) };

async function getDariahEuDocumentId(db: Database) {
	const entity = await db.query.entities.findFirst({
		columns: { id: true },
		where: { slug: "dariah-eu", type: { type: "organisational_units" } },
	});
	assert(entity, "No DARIAH-EU organisational unit in database.");

	return entity.id;
}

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
	await db
		.insert(schema.entities)
		.values({ id: documentId, slug: `last-day-${id}`, typeId: entityType.id });
	await db.insert(schema.entityVersions).values({ id, entityId: documentId, statusId: status.id });

	return { documentId, id };
}

type Duration = typeof endsToday;

/** A unit whose relation to DARIAH-EU has the given duration. */
async function seedUnit(
	db: Database,
	type: "country" | "working_group",
	relation: "is_member_of" | "is_part_of",
	duration: Duration,
) {
	const [unitType, relationStatus, dariahEuDocumentId] = await Promise.all([
		db.query.organisationalUnitTypes.findFirst({ columns: { id: true }, where: { type } }),
		db.query.organisationalUnitStatus.findFirst({
			columns: { id: true },
			where: { status: relation },
		}),
		getDariahEuDocumentId(db),
	]);
	assert(unitType, "No organisational unit type in database.");
	assert(relationStatus, "No organisational unit status in database.");

	const unit = await seedPublishedVersion(db, "organisational_units");
	await db
		.insert(schema.organisationalUnits)
		.values({ id: unit.id, name: `Unit ${unit.id}`, typeId: unitType.id });
	await db.insert(schema.organisationalUnitsRelations).values({
		unitDocumentId: unit.documentId,
		relatedUnitDocumentId: dariahEuDocumentId,
		status: relationStatus.id,
		duration,
	});

	return unit;
}

async function seedChair(db: Database, unitDocumentId: string, duration: Duration) {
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
		organisationalUnitDocumentId: unitDocumentId,
		roleTypeId: role.id,
		duration,
	});

	return person;
}

/** A project in which DARIAH-EU participates. */
async function seedProject(db: Database, duration: Duration) {
	const [scope, role, dariahEuDocumentId] = await Promise.all([
		db.query.projectScopes.findFirst({ columns: { id: true } }),
		db.query.projectRoles.findFirst({ columns: { id: true }, where: { role: "participant" } }),
		getDariahEuDocumentId(db),
	]);
	assert(scope, "No project scope in database.");
	assert(role, "No project role in database.");

	const project = await seedPublishedVersion(db, "projects");
	await db.insert(schema.projects).values({
		id: project.id,
		name: `Project ${project.id}`,
		summary: "Summary",
		duration,
		scopeId: scope.id,
	});
	await db.insert(schema.projectsToOrganisationalUnits).values({
		projectDocumentId: project.documentId,
		unitDocumentId: dariahEuDocumentId,
		roleId: role.id,
	});

	return project;
}

function getIds(body: unknown): Array<string> {
	return (body as { data: Array<{ id: string }> }).data.map((item) => item.id);
}

describe("the last day of a duration", () => {
	it.each(["projects", "dariah-projects"] as const)("still counts in /%s", async (route) => {
		await withTransaction(async (db) => {
			const current = await seedProject(db, endsToday);
			const former = await seedProject(db, endedYesterday);
			const client = createTestClient(db);

			const [active, inactive] = [
				getIds(
					await (await client[route].$get({ query: { status: "active", limit: "100" } })).json(),
				),
				getIds(
					await (await client[route].$get({ query: { status: "inactive", limit: "100" } })).json(),
				),
			];

			expect(active).toContain(current.id);
			expect(active).not.toContain(former.id);
			expect(inactive).toContain(former.id);
			expect(inactive).not.toContain(current.id);
		});
	});

	it("still counts for working groups and their chairs", async () => {
		await withTransaction(async (db) => {
			const current = await seedUnit(db, "working_group", "is_part_of", endsToday);
			const former = await seedUnit(db, "working_group", "is_part_of", endedYesterday);
			const chair = await seedChair(db, current.documentId, endsToday);
			await seedChair(db, current.documentId, endedYesterday);
			const lastChair = await seedChair(db, former.documentId, endedYesterday);
			const client = createTestClient(db);

			const active = getIds(
				await (
					await client["working-groups"].$get({ query: { status: "active", limit: "100" } })
				).json(),
			);

			expect(active).toContain(current.id);
			expect(active).not.toContain(former.id);

			async function getChairIds(id: string) {
				const response = await client["working-groups"][":id"].$get({ param: { id } });
				const body = (await response.json()) as { chairs: Array<{ id: string }> };

				return body.chairs.map((person) => person.id);
			}

			expect(await getChairIds(current.id)).toEqual([chair.id]);
			expect(await getChairIds(former.id)).toEqual([lastChair.id]);
		});
	});

	it("still counts for member countries", async () => {
		await withTransaction(async (db) => {
			const client = createTestClient(db);
			const getStatistics = async () =>
				(await (await client.statistics.$get()).json()) as { memberCountries: number };

			const before = await getStatistics();
			const current = await seedUnit(db, "country", "is_member_of", endsToday);
			const former = await seedUnit(db, "country", "is_member_of", endedYesterday);
			const after = await getStatistics();

			const ids = getIds(
				await (await client["members-partners"].$get({ query: { limit: "100" } })).json(),
			);

			expect(ids).toContain(current.id);
			expect(ids).not.toContain(former.id);
			expect(after.memberCountries).toBe(before.memberCountries + 1);
		});
	});

	it("still counts for the positions of a person", async () => {
		await withTransaction(async (db) => {
			const unit = await seedUnit(db, "working_group", "is_part_of", endsToday);
			const person = await seedChair(db, unit.documentId, endsToday);
			const former = await seedChair(db, unit.documentId, endedYesterday);
			const client = createTestClient(db);

			async function getPositions(id: string) {
				const response = await client.persons[":id"].$get({ param: { id } });
				const body = (await response.json()) as { positions: Array<unknown> | null };

				return body.positions ?? [];
			}

			expect(await getPositions(person.id)).toHaveLength(1);
			expect(await getPositions(former.id)).toHaveLength(0);
		});
	});
});
