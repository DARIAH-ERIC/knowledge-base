import { randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";
import { describe, expect, it, vi } from "vitest";

import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { withTransaction } from "@/test/lib/with-transaction";

// The delegated edit guards redirect (next navigation) + read the locale on the deny path. Replace both
// with minimal stubs: a denied check throws a recognizable error, and the locale lookup resolves — both
// without loading the real Next-runtime modules (which don't import outside a request/Next context).
vi.mock("@/lib/navigation/navigation", () => {
	return {
		redirect: () => {
			throw new Error("REDIRECT");
		},
	};
});
vi.mock("next-intl/server", () => {
	return {
		getLocale: () => Promise.resolve("en"),
	};
});

const { can, canReadAllWorkingGroupReports, isActiveJrcMember } =
	await import("@/lib/auth/permissions");
const { assertCanEditPerson } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/_lib/authorize-delegated-person");
const { assertCanManageCountryInstitutionRelation, assertCanEditCountryInstitution } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/countries/[code]/edit/_lib/authorize-country-institution-relation");
const { createDraftDocument } = await import("@/lib/data/entity-lifecycle");
const { getDariahEricDocumentId } = await import("@/lib/data/unit-relations");
const { jointResearchCommitteeSlug } = await import("@/lib/data/governance-body-slugs");

type Tx = Transaction;

const ACTIVE_DURATION = { start: new Date("2020-01-01T00:00:00.000Z") } as const;
const ENDED_DURATION = {
	start: new Date("2020-01-01T00:00:00.000Z"),
	end: new Date("2021-01-01T00:00:00.000Z"),
} as const;

function makeUser(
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

async function entityTypeId(tx: Tx, type: "organisational_units" | "persons"): Promise<string> {
	const row = await tx.query.entityTypes.findFirst({ where: { type }, columns: { id: true } });
	assert(row, `entity type "${type}" not seeded`);
	return row.id;
}

async function orgUnitTypeId(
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

async function roleTypeId(
	tx: Tx,
	type: (typeof schema.personRoleTypesEnum)[number],
): Promise<string> {
	const row = await tx.query.personRoleTypes.findFirst({ where: { type }, columns: { id: true } });
	assert(row, `person role type "${type}" not seeded`);
	return row.id;
}

async function statusId(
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
async function seedUnit(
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
async function seedPersonDocument(tx: Tx): Promise<string> {
	const { documentId } = await createDraftDocument(
		tx,
		await entityTypeId(tx, "persons"),
		`e2e-person-${randomUUID()}`,
	);
	return documentId;
}

async function seedPersonRelation(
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

async function seedUnitRelation(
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

describe("can() — organisational_unit update/read gate", () => {
	it("working group: only chairs/vice-chairs may update; members read; others are denied", async () => {
		await withTransaction(async (tx) => {
			const wg = await seedUnit(tx, "working_group");
			const chair = await seedPersonDocument(tx);
			const viceChair = await seedPersonDocument(tx);
			const member = await seedPersonDocument(tx);
			const stranger = await seedPersonDocument(tx);

			await seedPersonRelation(tx, {
				personDocumentId: chair,
				organisationalUnitDocumentId: wg,
				role: "is_chair_of",
			});
			await seedPersonRelation(tx, {
				personDocumentId: viceChair,
				organisationalUnitDocumentId: wg,
				role: "is_vice_chair_of",
			});
			await seedPersonRelation(tx, {
				personDocumentId: member,
				organisationalUnitDocumentId: wg,
				role: "is_member_of",
			});

			const resource = { type: "organisational_unit", id: wg } as const;

			expect(await can(makeUser({ personDocumentId: chair }), "update", resource, tx)).toBe(true);
			expect(await can(makeUser({ personDocumentId: viceChair }), "update", resource, tx)).toBe(
				true,
			);
			expect(await can(makeUser({ personDocumentId: member }), "update", resource, tx)).toBe(false);
			expect(await can(makeUser({ personDocumentId: member }), "read", resource, tx)).toBe(true);
			expect(await can(makeUser({ personDocumentId: stranger }), "update", resource, tx)).toBe(
				false,
			);
			expect(await can(makeUser({ personDocumentId: stranger }), "read", resource, tx)).toBe(false);
			expect(await can(makeUser({ role: "admin" }), "update", resource, tx)).toBe(true);
		});
	});

	it("country: only coordinators/deputies may update; staff & representatives read", async () => {
		await withTransaction(async (tx) => {
			const country = await seedUnit(tx, "country");
			const coordinator = await seedPersonDocument(tx);
			const staff = await seedPersonDocument(tx);
			const representative = await seedPersonDocument(tx);
			const stranger = await seedPersonDocument(tx);

			await seedPersonRelation(tx, {
				personDocumentId: coordinator,
				organisationalUnitDocumentId: country,
				role: "national_coordinator",
			});
			await seedPersonRelation(tx, {
				personDocumentId: staff,
				organisationalUnitDocumentId: country,
				role: "national_coordination_staff",
			});
			await seedPersonRelation(tx, {
				personDocumentId: representative,
				organisationalUnitDocumentId: country,
				role: "national_representative",
			});

			const resource = { type: "organisational_unit", id: country } as const;

			expect(await can(makeUser({ personDocumentId: coordinator }), "update", resource, tx)).toBe(
				true,
			);
			expect(await can(makeUser({ personDocumentId: staff }), "update", resource, tx)).toBe(false);
			expect(await can(makeUser({ personDocumentId: staff }), "read", resource, tx)).toBe(true);
			expect(
				await can(makeUser({ personDocumentId: representative }), "update", resource, tx),
			).toBe(false);
			expect(await can(makeUser({ personDocumentId: representative }), "read", resource, tx)).toBe(
				true,
			);
			expect(await can(makeUser({ personDocumentId: stranger }), "read", resource, tx)).toBe(false);
		});
	});

	it("national consortium: resolves to its country — a coordinator of that country may update", async () => {
		await withTransaction(async (tx) => {
			const country = await seedUnit(tx, "country");
			const consortium = await seedUnit(tx, "national_consortium");
			await seedUnitRelation(tx, {
				unitDocumentId: consortium,
				relatedUnitDocumentId: country,
				status: "is_national_consortium_of",
			});

			const coordinator = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: coordinator,
				organisationalUnitDocumentId: country,
				role: "national_coordinator",
			});
			const stranger = await seedPersonDocument(tx);

			const resource = { type: "organisational_unit", id: consortium } as const;

			expect(await can(makeUser({ personDocumentId: coordinator }), "update", resource, tx)).toBe(
				true,
			);
			expect(await can(makeUser({ personDocumentId: stranger }), "update", resource, tx)).toBe(
				false,
			);
		});
	});
});

/**
 * The JRC is identified by slug, and slugs are unique per entity type: reuse the seeded JRC when
 * the database has one, else create it.
 */
async function getOrSeedJrc(tx: Tx): Promise<string> {
	const existing = await tx.query.entities.findFirst({
		where: {
			slug: jointResearchCommitteeSlug,
			typeId: await entityTypeId(tx, "organisational_units"),
		},
		columns: { id: true },
	});
	return existing?.id ?? seedUnit(tx, "governance_body", jointResearchCommitteeSlug);
}

async function seedCampaign(tx: Tx): Promise<string> {
	const [campaign] = await tx
		.insert(schema.reportingCampaigns)
		.values({ year: 9000 + Math.floor(Math.random() * 999), status: "open" })
		.returning({ id: schema.reportingCampaigns.id });
	assert(campaign);
	return campaign.id;
}

describe("can() — working group reports for the JRC", () => {
	it("active JRC members and chairs may read every working group report, but not edit, confirm, or read country reports", async () => {
		await withTransaction(async (tx) => {
			const jrc = await getOrSeedJrc(tx);
			const wg = await seedUnit(tx, "working_group");
			const country = await seedUnit(tx, "country");
			const campaignId = await seedCampaign(tx);

			const [wgReport] = await tx
				.insert(schema.workingGroupReports)
				.values({ campaignId, workingGroupDocumentId: wg })
				.returning({ id: schema.workingGroupReports.id });
			const [countryReport] = await tx
				.insert(schema.countryReports)
				.values({ campaignId, countryDocumentId: country })
				.returning({ id: schema.countryReports.id });
			assert(wgReport);
			assert(countryReport);

			const member = await seedPersonDocument(tx);
			const chair = await seedPersonDocument(tx);
			const viceChair = await seedPersonDocument(tx);
			const stranger = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: member,
				organisationalUnitDocumentId: jrc,
				role: "is_member_of",
			});
			await seedPersonRelation(tx, {
				personDocumentId: chair,
				organisationalUnitDocumentId: jrc,
				role: "is_chair_of",
			});
			await seedPersonRelation(tx, {
				personDocumentId: viceChair,
				organisationalUnitDocumentId: jrc,
				role: "is_vice_chair_of",
			});

			const wgResource = { type: "working_group_report", id: wgReport.id } as const;
			const countryResource = { type: "country_report", id: countryReport.id } as const;

			for (const personDocumentId of [member, chair, viceChair]) {
				const user = makeUser({ personDocumentId });
				expect(await isActiveJrcMember(user, tx)).toBe(true);
				expect(await canReadAllWorkingGroupReports(user, tx)).toBe(true);
				expect(await can(user, "read", wgResource, tx)).toBe(true);
				expect(await can(user, "update", wgResource, tx)).toBe(false);
				expect(await can(user, "confirm", wgResource, tx)).toBe(false);
				expect(await can(user, "read", countryResource, tx)).toBe(false);
				// Report access does not extend to the working group itself.
				expect(await can(user, "read", { type: "organisational_unit", id: wg }, tx)).toBe(false);
			}

			const strangerUser = makeUser({ personDocumentId: stranger });
			expect(await canReadAllWorkingGroupReports(strangerUser, tx)).toBe(false);
			expect(await can(strangerUser, "read", wgResource, tx)).toBe(false);
		});
	});

	it("former JRC members, other roles, and a JRC-slug unit that is not a governance body grant nothing", async () => {
		await withTransaction(async (tx) => {
			const jrc = await getOrSeedJrc(tx);
			const wg = await seedUnit(tx, "working_group");
			const campaignId = await seedCampaign(tx);
			const [wgReport] = await tx
				.insert(schema.workingGroupReports)
				.values({ campaignId, workingGroupDocumentId: wg })
				.returning({ id: schema.workingGroupReports.id });
			assert(wgReport);
			const wgResource = { type: "working_group_report", id: wgReport.id } as const;

			const formerMember = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: formerMember,
				organisationalUnitDocumentId: jrc,
				role: "is_member_of",
				duration: ENDED_DURATION,
			});

			const contact = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: contact,
				organisationalUnitDocumentId: jrc,
				role: "is_contact_for",
			});

			for (const personDocumentId of [formerMember, contact]) {
				const user = makeUser({ personDocumentId });
				expect(await isActiveJrcMember(user, tx)).toBe(false);
				expect(await can(user, "read", wgResource, tx)).toBe(false);
			}

			// The slug alone is not enough: a unit carrying it must also be a governance body.
			const member = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: member,
				organisationalUnitDocumentId: jrc,
				role: "is_member_of",
			});
			const memberUser = makeUser({ personDocumentId: member });
			expect(await isActiveJrcMember(memberUser, tx)).toBe(true);

			const lifecycle = await tx.query.documentLifecycle.findFirst({
				where: { documentId: jrc },
				columns: { draftId: true, publishedId: true },
			});
			const jrcVersionId = lifecycle?.draftId ?? lifecycle?.publishedId;
			assert(jrcVersionId);
			await tx
				.update(schema.organisationalUnits)
				.set({ typeId: await orgUnitTypeId(tx, "working_group") })
				.where(eq(schema.organisationalUnits.id, jrcVersionId));

			expect(await isActiveJrcMember(memberUser, tx)).toBe(false);
			expect(await can(memberUser, "read", wgResource, tx)).toBe(false);
		});
	});

	it("a JRC member who is also national coordinator keeps full rights on their country's report", async () => {
		await withTransaction(async (tx) => {
			const jrc = await getOrSeedJrc(tx);
			const wg = await seedUnit(tx, "working_group");
			const ownCountry = await seedUnit(tx, "country");
			const otherCountry = await seedUnit(tx, "country");
			const campaignId = await seedCampaign(tx);

			const [wgReport] = await tx
				.insert(schema.workingGroupReports)
				.values({ campaignId, workingGroupDocumentId: wg })
				.returning({ id: schema.workingGroupReports.id });
			const [ownCountryReport] = await tx
				.insert(schema.countryReports)
				.values({ campaignId, countryDocumentId: ownCountry })
				.returning({ id: schema.countryReports.id });
			const [otherCountryReport] = await tx
				.insert(schema.countryReports)
				.values({ campaignId, countryDocumentId: otherCountry })
				.returning({ id: schema.countryReports.id });
			assert(wgReport);
			assert(ownCountryReport);
			assert(otherCountryReport);

			const person = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: person,
				organisationalUnitDocumentId: jrc,
				role: "is_member_of",
			});
			await seedPersonRelation(tx, {
				personDocumentId: person,
				organisationalUnitDocumentId: ownCountry,
				role: "national_coordinator",
			});
			const user = makeUser({ personDocumentId: person });

			const wgResource = { type: "working_group_report", id: wgReport.id } as const;
			const ownCountryResource = { type: "country_report", id: ownCountryReport.id } as const;
			const otherCountryResource = { type: "country_report", id: otherCountryReport.id } as const;

			// National coordinator rights on their own country, unaffected by the JRC role.
			expect(await can(user, "read", ownCountryResource, tx)).toBe(true);
			expect(await can(user, "update", ownCountryResource, tx)).toBe(true);
			expect(await can(user, "confirm", ownCountryResource, tx)).toBe(true);
			expect(await can(user, "update", { type: "organisational_unit", id: ownCountry }, tx)).toBe(
				true,
			);

			// The JRC role adds read access to working group reports only, not to other countries.
			expect(await can(user, "read", wgResource, tx)).toBe(true);
			expect(await can(user, "update", wgResource, tx)).toBe(false);
			expect(await can(user, "read", otherCountryResource, tx)).toBe(false);
		});
	});

	it("a JRC member who is also chair of a working group keeps full rights on that group's report", async () => {
		await withTransaction(async (tx) => {
			const jrc = await getOrSeedJrc(tx);
			const ownWg = await seedUnit(tx, "working_group");
			const otherWg = await seedUnit(tx, "working_group");
			const campaignId = await seedCampaign(tx);

			const [ownReport] = await tx
				.insert(schema.workingGroupReports)
				.values({ campaignId, workingGroupDocumentId: ownWg })
				.returning({ id: schema.workingGroupReports.id });
			const [otherReport] = await tx
				.insert(schema.workingGroupReports)
				.values({ campaignId, workingGroupDocumentId: otherWg })
				.returning({ id: schema.workingGroupReports.id });
			assert(ownReport);
			assert(otherReport);

			const person = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: person,
				organisationalUnitDocumentId: jrc,
				role: "is_chair_of",
			});
			await seedPersonRelation(tx, {
				personDocumentId: person,
				organisationalUnitDocumentId: ownWg,
				role: "is_chair_of",
			});
			const user = makeUser({ personDocumentId: person });

			const ownResource = { type: "working_group_report", id: ownReport.id } as const;
			const otherResource = { type: "working_group_report", id: otherReport.id } as const;

			expect(await can(user, "read", ownResource, tx)).toBe(true);
			expect(await can(user, "update", ownResource, tx)).toBe(true);
			expect(await can(user, "confirm", ownResource, tx)).toBe(true);
			expect(await can(user, "update", { type: "organisational_unit", id: ownWg }, tx)).toBe(true);

			expect(await can(user, "read", otherResource, tx)).toBe(true);
			expect(await can(user, "update", otherResource, tx)).toBe(false);
			expect(await can(user, "confirm", otherResource, tx)).toBe(false);
			expect(await can(user, "read", { type: "organisational_unit", id: otherWg }, tx)).toBe(false);
		});
	});

	it("an ended JRC membership removes the extra read access but keeps the person's other roles", async () => {
		await withTransaction(async (tx) => {
			const jrc = await getOrSeedJrc(tx);
			const ownWg = await seedUnit(tx, "working_group");
			const otherWg = await seedUnit(tx, "working_group");
			const campaignId = await seedCampaign(tx);

			const [ownReport] = await tx
				.insert(schema.workingGroupReports)
				.values({ campaignId, workingGroupDocumentId: ownWg })
				.returning({ id: schema.workingGroupReports.id });
			const [otherReport] = await tx
				.insert(schema.workingGroupReports)
				.values({ campaignId, workingGroupDocumentId: otherWg })
				.returning({ id: schema.workingGroupReports.id });
			assert(ownReport);
			assert(otherReport);

			const person = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: person,
				organisationalUnitDocumentId: jrc,
				role: "is_member_of",
				duration: ENDED_DURATION,
			});
			await seedPersonRelation(tx, {
				personDocumentId: person,
				organisationalUnitDocumentId: ownWg,
				role: "is_chair_of",
			});
			const user = makeUser({ personDocumentId: person });

			const ownResource = { type: "working_group_report", id: ownReport.id } as const;
			const otherResource = { type: "working_group_report", id: otherReport.id } as const;

			expect(await isActiveJrcMember(user, tx)).toBe(false);
			expect(await canReadAllWorkingGroupReports(user, tx)).toBe(false);

			expect(await can(user, "read", ownResource, tx)).toBe(true);
			expect(await can(user, "update", ownResource, tx)).toBe(true);
			expect(await can(user, "confirm", ownResource, tx)).toBe(true);

			expect(await can(user, "read", otherResource, tx)).toBe(false);
		});
	});

	it("working group chairs keep read, update, and confirm rights on their own report", async () => {
		await withTransaction(async (tx) => {
			const wg = await seedUnit(tx, "working_group");
			const campaignId = await seedCampaign(tx);
			const [wgReport] = await tx
				.insert(schema.workingGroupReports)
				.values({ campaignId, workingGroupDocumentId: wg })
				.returning({ id: schema.workingGroupReports.id });
			assert(wgReport);
			const wgResource = { type: "working_group_report", id: wgReport.id } as const;

			const chair = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: chair,
				organisationalUnitDocumentId: wg,
				role: "is_chair_of",
			});
			const user = makeUser({ personDocumentId: chair });

			expect(await can(user, "read", wgResource, tx)).toBe(true);
			expect(await can(user, "update", wgResource, tx)).toBe(true);
			expect(await can(user, "confirm", wgResource, tx)).toBe(true);
		});
	});
});

describe("delegated edit guards", () => {
	it("assertCanEditPerson: allows when the person is in a managed unit, denies otherwise", async () => {
		await withTransaction(async (tx) => {
			const wg = await seedUnit(tx, "working_group");
			const chair = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: chair,
				organisationalUnitDocumentId: wg,
				role: "is_chair_of",
			});

			// A person linked to the chair's working group → editable by the chair.
			const editablePerson = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: editablePerson,
				organisationalUnitDocumentId: wg,
				role: "is_member_of",
			});

			// A person linked only to an unrelated working group → not editable by the chair.
			const otherWg = await seedUnit(tx, "working_group");
			const foreignPerson = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: foreignPerson,
				organisationalUnitDocumentId: otherWg,
				role: "is_member_of",
			});

			const chairUser = makeUser({ personDocumentId: chair });

			await expect(assertCanEditPerson(chairUser, editablePerson, tx)).resolves.toBeUndefined();
			await expect(assertCanEditPerson(chairUser, foreignPerson, tx)).rejects.toThrow("REDIRECT");
			await expect(
				assertCanEditPerson(makeUser({ role: "admin" }), foreignPerson, tx),
			).resolves.toBeUndefined();
		});
	});

	it("assertCanEditPerson: allows every person a managed unit lists, incl. ended and consortium relations", async () => {
		await withTransaction(async (tx) => {
			const country = await seedUnit(tx, "country");
			const consortium = await seedUnit(tx, "national_consortium");
			await seedUnitRelation(tx, {
				unitDocumentId: consortium,
				relatedUnitDocumentId: country,
				status: "is_national_consortium_of",
			});
			const coordinator = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: coordinator,
				organisationalUnitDocumentId: country,
				role: "national_coordinator",
			});

			// A former member is still listed on the country's People tab.
			const formerMember = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: formerMember,
				organisationalUnitDocumentId: country,
				role: "national_representative",
				duration: ENDED_DURATION,
			});

			const consortiumMember = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: consortiumMember,
				organisationalUnitDocumentId: consortium,
				role: "national_coordination_staff",
			});

			const user = makeUser({ personDocumentId: coordinator });

			await expect(assertCanEditPerson(user, formerMember, tx)).resolves.toBeUndefined();
			await expect(assertCanEditPerson(user, consortiumMember, tx)).resolves.toBeUndefined();
		});
	});

	it("country institution guards: allow every institution the Institutions tab lists, incl. ended located-in", async () => {
		await withTransaction(async (tx) => {
			const ericDocumentId = await getDariahEricDocumentId();
			assert(ericDocumentId, "DARIAH ERIC must be seeded for this test");

			const country = await seedUnit(tx, "country");
			const coordinator = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: coordinator,
				organisationalUnitDocumentId: country,
				role: "national_coordinator",
			});

			// `getEricInstitutionsForCountry` lists institutions by any located-in row, current or not.
			const formerInstitution = await seedUnit(tx, "institution");
			await seedUnitRelation(tx, {
				unitDocumentId: formerInstitution,
				relatedUnitDocumentId: country,
				status: "is_located_in",
				duration: ENDED_DURATION,
			});

			const user = makeUser({ personDocumentId: coordinator });

			await expect(
				assertCanEditCountryInstitution(user, formerInstitution, tx),
			).resolves.toBeUndefined();
			await expect(
				assertCanManageCountryInstitutionRelation(
					user,
					{ institutionDocumentId: formerInstitution, relatedUnitDocumentId: ericDocumentId },
					tx,
				),
			).resolves.toBeUndefined();
		});
	});

	it("assertCanManageCountryInstitutionRelation: requires ERIC target + own-country institution", async () => {
		await withTransaction(async (tx) => {
			const ericDocumentId = await getDariahEricDocumentId();
			assert(ericDocumentId, "DARIAH ERIC must be seeded for this test");

			const country = await seedUnit(tx, "country");
			const coordinator = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: coordinator,
				organisationalUnitDocumentId: country,
				role: "national_coordinator",
			});

			// Institution located in the coordinator's country.
			const institution = await seedUnit(tx, "institution");
			await seedUnitRelation(tx, {
				unitDocumentId: institution,
				relatedUnitDocumentId: country,
				status: "is_located_in",
			});

			// Institution located in a different (unmanaged) country.
			const otherCountry = await seedUnit(tx, "country");
			const foreignInstitution = await seedUnit(tx, "institution");
			await seedUnitRelation(tx, {
				unitDocumentId: foreignInstitution,
				relatedUnitDocumentId: otherCountry,
				status: "is_located_in",
			});

			const user = makeUser({ personDocumentId: coordinator });

			// Allowed: own-country institution, targeting ERIC.
			await expect(
				assertCanManageCountryInstitutionRelation(
					user,
					{ institutionDocumentId: institution, relatedUnitDocumentId: ericDocumentId },
					tx,
				),
			).resolves.toBeUndefined();

			// Denied: not targeting ERIC.
			await expect(
				assertCanManageCountryInstitutionRelation(
					user,
					{ institutionDocumentId: institution, relatedUnitDocumentId: country },
					tx,
				),
			).rejects.toThrow("REDIRECT");

			// Denied: institution located in a country the coordinator does not manage.
			await expect(
				assertCanManageCountryInstitutionRelation(
					user,
					{ institutionDocumentId: foreignInstitution, relatedUnitDocumentId: ericDocumentId },
					tx,
				),
			).rejects.toThrow("REDIRECT");
		});
	});

	it("assertCanEditCountryInstitution: allows own-country institutions, denies others", async () => {
		await withTransaction(async (tx) => {
			const country = await seedUnit(tx, "country");
			const coordinator = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: coordinator,
				organisationalUnitDocumentId: country,
				role: "national_coordinator",
			});

			const ownInstitution = await seedUnit(tx, "institution");
			await seedUnitRelation(tx, {
				unitDocumentId: ownInstitution,
				relatedUnitDocumentId: country,
				status: "is_located_in",
			});

			const otherCountry = await seedUnit(tx, "country");
			const foreignInstitution = await seedUnit(tx, "institution");
			await seedUnitRelation(tx, {
				unitDocumentId: foreignInstitution,
				relatedUnitDocumentId: otherCountry,
				status: "is_located_in",
			});

			const user = makeUser({ personDocumentId: coordinator });

			await expect(
				assertCanEditCountryInstitution(user, ownInstitution, tx),
			).resolves.toBeUndefined();
			await expect(assertCanEditCountryInstitution(user, foreignInstitution, tx)).rejects.toThrow(
				"REDIRECT",
			);
		});
	});
});
