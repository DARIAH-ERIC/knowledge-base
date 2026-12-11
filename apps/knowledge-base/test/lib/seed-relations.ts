import { randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";

import { createDraftDocument } from "@/lib/data/entity-lifecycle";
import { jointResearchCommitteeSlug } from "@/lib/data/governance-body-slugs";
import type { Transaction } from "@/lib/db";

/** Seeding helpers for tests of permissions and of the lists derived from them. */

type Tx = Transaction;

export const ACTIVE_DURATION = { start: new Date("2020-01-01T00:00:00.000Z") } as const;
export const ENDED_DURATION = {
	start: new Date("2020-01-01T00:00:00.000Z"),
	end: new Date("2021-01-01T00:00:00.000Z"),
} as const;

export function makeUser(
	overrides: Readonly<{
		role?: "admin" | "user";
		personDocumentId?: string | null;
		organisationalUnitDocumentId?: string | null;
	}>,
): User {
	return {
		role: overrides.role ?? "user",
		personDocumentId: overrides.personDocumentId ?? null,
		organisationalUnitDocumentId: overrides.organisationalUnitDocumentId ?? null,
	} as unknown as User;
}

export async function entityTypeId(
	tx: Tx,
	type: "organisational_units" | "persons",
): Promise<string> {
	const row = await tx.query.entityTypes.findFirst({ where: { type }, columns: { id: true } });
	assert(row, `entity type "${type}" not seeded`);
	return row.id;
}

export async function orgUnitTypeId(
	tx: Tx,
	type: (typeof schema.organisationalUnitTypesEnum)[number],
): Promise<string> {
	const row = await tx.query.organisationalUnitTypes.findFirst({
		where: { type },
		columns: { id: true },
	});
	assert(row, `organisational unit type "${type}" not seeded`);
	return row.id;
}

export async function roleTypeId(
	tx: Tx,
	type: (typeof schema.personRoleTypesEnum)[number],
): Promise<string> {
	const row = await tx.query.personRoleTypes.findFirst({ where: { type }, columns: { id: true } });
	assert(row, `person role type "${type}" not seeded`);
	return row.id;
}

export async function statusId(
	tx: Tx,
	status: (typeof schema.organisationalUnitStatusEnum)[number],
): Promise<string> {
	const row = await tx.query.organisationalUnitStatus.findFirst({
		where: { status },
		columns: { id: true },
	});
	assert(row, `organisational unit status "${status}" not seeded`);
	return row.id;
}

/** Seeds a (draft) organisational unit of the given type and returns its document id. */
export async function seedUnit(
	tx: Tx,
	type: (typeof schema.organisationalUnitTypesEnum)[number],
	slug = `e2e-${type}-${randomUUID()}`,
): Promise<string> {
	const { documentId, versionId } = await createDraftDocument(
		tx,
		await entityTypeId(tx, "organisational_units"),
		slug,
	);
	await tx.insert(schema.organisationalUnits).values({
		id: versionId,
		name: `Test ${type} ${documentId.slice(0, 8)}`,
		typeId: await orgUnitTypeId(tx, type),
	});
	return documentId;
}

/** Seeds a (draft) person document and returns its document id. */
export async function seedPersonDocument(tx: Tx): Promise<string> {
	const { documentId } = await createDraftDocument(
		tx,
		await entityTypeId(tx, "persons"),
		`e2e-person-${randomUUID()}`,
	);
	return documentId;
}

export async function seedPersonRelation(
	tx: Tx,
	input: Readonly<{
		personDocumentId: string;
		organisationalUnitDocumentId: string;
		role: (typeof schema.personRoleTypesEnum)[number];
		duration?: { start: Date; end?: Date };
	}>,
): Promise<void> {
	await tx.insert(schema.personsToOrganisationalUnits).values({
		personDocumentId: input.personDocumentId,
		organisationalUnitDocumentId: input.organisationalUnitDocumentId,
		roleTypeId: await roleTypeId(tx, input.role),
		duration: input.duration ?? ACTIVE_DURATION,
	});
}

export async function seedUnitRelation(
	tx: Tx,
	input: Readonly<{
		unitDocumentId: string;
		relatedUnitDocumentId: string;
		status: (typeof schema.organisationalUnitStatusEnum)[number];
		duration?: { start: Date; end?: Date };
	}>,
): Promise<void> {
	await tx.insert(schema.organisationalUnitsRelations).values({
		unitDocumentId: input.unitDocumentId,
		relatedUnitDocumentId: input.relatedUnitDocumentId,
		status: await statusId(tx, input.status),
		duration: input.duration ?? ACTIVE_DURATION,
	});
}

/**
 * The JRC is identified by slug, and slugs are unique per entity type: reuse the seeded JRC when
 * the database has one, else create it.
 */
export async function getOrSeedJrc(tx: Tx): Promise<string> {
	const existing = await tx.query.entities.findFirst({
		where: {
			slug: jointResearchCommitteeSlug,
			typeId: await entityTypeId(tx, "organisational_units"),
		},
		columns: { id: true },
	});
	return existing?.id ?? seedUnit(tx, "governance_body", jointResearchCommitteeSlug);
}

export async function seedCampaign(tx: Tx): Promise<string> {
	const [campaign] = await tx
		.insert(schema.reportingCampaigns)
		.values({ year: 9000 + Math.floor(Math.random() * 999), status: "open" })
		.returning({ id: schema.reportingCampaigns.id });
	assert(campaign);
	return campaign.id;
}
