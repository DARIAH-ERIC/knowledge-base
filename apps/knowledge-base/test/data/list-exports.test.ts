import { randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { describe, expect, it } from "vitest";

import { createDraftDocument } from "@/lib/data/entity-lifecycle";
import {
	getOrganisationalUnitExportDetails,
	getPersonExportDetails,
	getServiceExportDetails,
	inListOrder,
	withListFields,
} from "@/lib/data/list-exports";
import type { Transaction } from "@/lib/db";
import { eq, sql } from "@/lib/db/sql";
import {
	entityTypeId,
	seedPersonRelation,
	seedUnit,
	seedUnitRelation,
} from "@/test/lib/seed-relations";
import { withTransaction } from "@/test/lib/with-transaction";

async function seedPerson(tx: Transaction, name: string): Promise<string> {
	const { documentId, versionId } = await createDraftDocument(
		tx,
		await entityTypeId(tx, "persons"),
		`test-person-${randomUUID()}`,
	);
	await tx.insert(schema.persons).values({ id: versionId, name, sortName: name });
	return documentId;
}

async function seedService(
	tx: Transaction,
	input: Readonly<{ name: string; owners: Array<string>; providers: Array<string> }>,
): Promise<string> {
	const [type, status, roles] = await Promise.all([
		tx.query.serviceTypes.findFirst({ where: { type: "internal" }, columns: { id: true } }),
		tx.query.serviceStatuses.findFirst({ where: { status: "live" }, columns: { id: true } }),
		tx.query.organisationalUnitServiceRoles.findMany({ columns: { id: true, role: true } }),
	]);
	assert(type, "internal service type not found in database");
	assert(status, "live service status not found in database");
	const ownerRole = roles.find((role) => role.role === "service_owner");
	const providerRole = roles.find((role) => role.role === "service_provider");
	assert(ownerRole != null && providerRole != null, "service roles not found in database");

	const [service] = await tx
		.insert(schema.services)
		.values({ name: input.name, typeId: type.id, statusId: status.id })
		.returning({ id: schema.services.id });
	assert(service);

	await tx.insert(schema.servicesToOrganisationalUnits).values([
		...input.owners.map((organisationalUnitDocumentId) => {
			return { serviceId: service.id, organisationalUnitDocumentId, roleId: ownerRole.id };
		}),
		...input.providers.map((organisationalUnitDocumentId) => {
			return { serviceId: service.id, organisationalUnitDocumentId, roleId: providerRole.id };
		}),
	]);

	return service.id;
}

describe("list exports", () => {
	it("exports services with their owner and provider units", async () => {
		await withTransaction(async (tx) => {
			const owner = await seedUnit(tx, "working_group");
			const provider = await seedUnit(tx, "institution");
			const sshocMarketplaceActorId = 900_000 + Math.floor(Math.random() * 99_999);
			await tx
				.update(schema.organisationalUnits)
				.set({ sshocMarketplaceActorId })
				.where(
					eq(
						schema.organisationalUnits.id,
						sql`(SELECT ${schema.entityVersions.id} FROM ${schema.entityVersions} WHERE ${schema.entityVersions.entityId} = ${provider})`,
					),
				);
			const serviceId = await seedService(tx, {
				name: `Test service ${randomUUID()}`,
				owners: [owner],
				providers: [provider],
			});

			const details = await getServiceExportDetails([serviceId], tx);
			const service = details.get(serviceId);

			assert(service);
			expect(service.type).toBe("internal");
			expect(service.status).toBe("live");
			expect(
				service.serviceOwners.map((unit) => [
					unit.documentId,
					"type" in unit ? unit.type : null,
					"sshocMarketplaceActorId" in unit ? unit.sshocMarketplaceActorId : undefined,
				]),
			).toEqual([[owner, "working_group", null]]);
			expect(
				service.serviceProviders.map((unit) => [
					unit.documentId,
					"type" in unit ? unit.type : null,
					"sshocMarketplaceActorId" in unit ? unit.sshocMarketplaceActorId : undefined,
				]),
			).toEqual([[provider, "institution", sshocMarketplaceActorId]]);
		});
	});

	it("exports unit relations in both directions, and the unit's people and services", async () => {
		await withTransaction(async (tx) => {
			const country = await seedUnit(tx, "country");
			const consortium = await seedUnit(tx, "national_consortium");
			const institution = await seedUnit(tx, "institution");
			await seedUnitRelation(tx, {
				unitDocumentId: consortium,
				relatedUnitDocumentId: country,
				status: "is_national_consortium_of",
			});
			await seedUnitRelation(tx, {
				unitDocumentId: institution,
				relatedUnitDocumentId: consortium,
				status: "is_partner_institution_of",
			});
			const person = await seedPerson(tx, "Test Person");
			await seedPersonRelation(tx, {
				personDocumentId: person,
				organisationalUnitDocumentId: consortium,
				role: "is_contact_for",
				duration: { start: new Date("2020-01-01T00:00:00.000Z") },
			});
			const serviceId = await seedService(tx, {
				name: `Test service ${randomUUID()}`,
				owners: [consortium],
				providers: [],
			});

			const details = await getOrganisationalUnitExportDetails([consortium], tx);
			const unit = details.get(consortium);

			assert(unit);
			expect(unit.type).toBe("national_consortium");
			expect(unit.isPublished).toBe(false);
			expect(
				unit.relations.map((relation) => [
					relation.source.documentId,
					relation.relation,
					relation.target.documentId,
				]),
			).toEqual(
				expect.arrayContaining([
					[consortium, "is_national_consortium_of", country],
					[institution, "is_partner_institution_of", consortium],
				]),
			);
			expect(unit.relations).toHaveLength(2);
			expect(
				unit.persons.map((role) => {
					return {
						documentId: role.person.documentId,
						name: "name" in role.person ? role.person.name : null,
						role: role.role,
						duration: role.duration,
					};
				}),
			).toEqual([
				{
					documentId: person,
					name: "Test Person",
					role: "is_contact_for",
					duration: { start: "2020-01-01T00:00:00.000Z", end: null },
				},
			]);
			expect(unit.services.map((entry) => [entry.role, entry.service.id])).toEqual([
				["service_owner", serviceId],
			]);
		});
	});

	it("exports persons with their roles", async () => {
		await withTransaction(async (tx) => {
			const workingGroup = await seedUnit(tx, "working_group");
			const person = await seedPerson(tx, "Chair Person");
			await seedPersonRelation(tx, {
				personDocumentId: person,
				organisationalUnitDocumentId: workingGroup,
				role: "is_chair_of",
			});

			const details = await getPersonExportDetails([person], tx);

			expect(
				details.get(person)?.roles.map((role) => [role.organisationalUnit.documentId, role.role]),
			).toEqual([[workingGroup, "is_chair_of"]]);
		});
	});
});

describe("inListOrder", () => {
	it("keeps the order of the list rows and drops rows without details", () => {
		const details = new Map([
			["a", { id: "a", name: "A", relations: [] }],
			["b", { id: "b", name: "B", relations: [] }],
		]);

		expect(
			inListOrder([{ id: "b" }, { id: "missing" }, { id: "a" }], details, (row) => row.id),
		).toEqual([details.get("b"), details.get("a")]);
	});

	it("places list-only fields before the relation lists", () => {
		const record = withListFields({ id: "a", relations: [], persons: [] }, { countryName: "X" });

		expect(Object.keys(record)).toEqual(["id", "countryName", "relations", "persons"]);
	});
});
