import { randomBytes, randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";
import { createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import {
	entityTypeId,
	seedPersonDocument,
	seedPersonRelation,
	seedUnit,
	seedUnitRelation,
} from "@/test/lib/seed-relations";
import { withTransaction } from "@/test/lib/with-transaction";

/** The guided forms end several relations at once: these tests check that they end the right ones. */
const { currentTx, currentUser } = vi.hoisted(() => {
	const currentTx: { value: Transaction | null } = { value: null };
	const currentUser: { value: User | null } = { value: null };
	return { currentTx, currentUser };
});

/** The actions write through the shared `db`: route it to the test's transaction. */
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

const { endCountryRoleAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/guided-forms/_lib/end-country-role.action");
const { retireUnitAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/guided-forms/_lib/retire-unit.action");
const { nationalCoordinatorCommitteeSlug } = await import("@/lib/data/governance-body-slugs");
const { getCountryRolePreflightForAdmin, getEndCountryRolePreflightForAdmin } =
	await import("@/lib/data/wizard-preflight");

const START = new Date("2020-01-01T00:00:00.000Z");
const END = "2024-12-31";
const ended = { start: START, end: new Date(`${END}T00:00:00.000Z`) };

/** Runs `fn` signed in as an administrator, in a rolled-back transaction the actions share. */
async function withAdmin(fn: (tx: Transaction, admin: User) => Promise<void>): Promise<void> {
	await withTransaction(async (tx) => {
		const [row] = await tx
			.insert(schema.users)
			.values({
				email: `${randomUUID()}@example.com`,
				name: "test-admin",
				passwordHash: "not-a-real-hash",
				twoFactorRecoveryCode: randomBytes(16),
				role: "admin",
				isEmailVerified: true,
			})
			.returning({ id: schema.users.id });
		assert(row);
		const admin = { id: row.id, role: "admin" } as unknown as User;
		currentTx.value = tx;
		currentUser.value = admin;
		try {
			await fn(tx, admin);
		} finally {
			currentTx.value = null;
			currentUser.value = null;
		}
	});
}

function toFormData(values: Record<string, string>): FormData {
	const formData = new FormData();
	for (const [key, value] of Object.entries(values)) {
		formData.set(key, value);
	}
	return formData;
}

async function getPersonRelation(
	tx: Transaction,
	personDocumentId: string,
	role: (typeof schema.personRoleTypesEnum)[number],
) {
	const relation = await tx.query.personsToOrganisationalUnits.findFirst({
		where: { personDocumentId, roleType: { type: role } },
		columns: { id: true, duration: true },
	});
	assert(relation);
	return relation;
}

async function getOrSeedCommittee(tx: Transaction): Promise<string> {
	const existing = await tx.query.entities.findFirst({
		where: {
			slug: nationalCoordinatorCommitteeSlug,
			typeId: await entityTypeId(tx, "organisational_units"),
		},
		columns: { id: true },
	});
	return existing?.id ?? seedUnit(tx, "governance_body", nationalCoordinatorCommitteeSlug);
}

describe("starting a country role", () => {
	/** The person chairs the committee already, but not for the whole time of the new role. */
	it("names the committee role which will be extended in the review", async () => {
		await withAdmin(async (tx, admin) => {
			const person = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId: person,
				organisationalUnitDocumentId: await getOrSeedCommittee(tx),
				role: "is_chair_of",
				duration: { start: START, end: new Date("2022-12-31T00:00:00.000Z") },
			});

			const preflight = await getCountryRolePreflightForAdmin(admin, {
				personDocumentId: person,
				personName: "Test Person",
				countryDocumentId: await seedUnit(tx, "country"),
				roleType: "national_coordinator",
				counterpartRoleType: null,
				start: "2021-01-01",
				end: END,
				lifecycle: "draft",
			});

			expect(preflight.items.find((item) => item.id === "counterpart")).toMatchObject({
				status: "update",
				roleType: "is_chair_of",
				start: START.toISOString(),
				end: ended.end.toISOString(),
			});
			expect(preflight.warnings).toEqual([
				expect.objectContaining({
					code: "counterpart_duration_mismatch",
					// oxlint-disable-next-line typescript/no-unsafe-assignment
					values: expect.objectContaining({ relation: "is chair of" }),
				}),
			]);
		});
	});
});

describe("ending a country role", () => {
	/** Seeds a deputy coordinator with a committee seat, who is also the national coordinator. */
	async function seedDeputy(tx: Transaction, coordinator: { start: Date; end?: Date }) {
		const committee = await getOrSeedCommittee(tx);
		const country = await seedUnit(tx, "country");
		const person = await seedPersonDocument(tx);

		for (const [role, unit, duration] of [
			["national_coordinator_deputy", country, { start: START }],
			["national_coordinator", country, coordinator],
			["is_member_of", committee, { start: START }],
		] as const) {
			await seedPersonRelation(tx, {
				personDocumentId: person,
				organisationalUnitDocumentId: unit,
				role,
				duration,
			});
		}

		return { person, deputy: await getPersonRelation(tx, person, "national_coordinator_deputy") };
	}

	const coordinatorSince = new Date("2023-01-01T00:00:00.000Z");
	const coordinatorAfterwards = new Date("2025-01-01T00:00:00.000Z");
	const beyondEnd = new Date("2030-12-31T00:00:00.000Z");

	it.each([
		["another open role", { start: coordinatorSince }],
		["an open role which starts afterwards", { start: coordinatorAfterwards }],
		["a role which ends later", { start: coordinatorSince, end: beyondEnd }],
	])("keeps the committee seat for %s", async (_name, coordinator) => {
		await withAdmin(async (tx) => {
			const { deputy, person } = await seedDeputy(tx, coordinator);

			const state = await endCountryRoleAction(
				createActionStateInitial(),
				toFormData({ appointmentId: deputy.id, end: END }),
			);
			expect(state.status, JSON.stringify(state)).toBe("success");

			const role = await getPersonRelation(tx, person, "national_coordinator_deputy");
			expect(role.duration).toEqual(ended);
			const seat = await getPersonRelation(tx, person, "is_member_of");
			expect(seat.duration).toEqual({ start: START });
		});
	});

	it("ends the committee seat when the other role has ended before", async () => {
		await withAdmin(async (tx) => {
			const { deputy, person } = await seedDeputy(tx, {
				start: START,
				end: new Date("2022-12-31T00:00:00.000Z"),
			});

			await endCountryRoleAction(
				createActionStateInitial(),
				toFormData({ appointmentId: deputy.id, end: END }),
			);

			const seat = await getPersonRelation(tx, person, "is_member_of");
			expect(seat.duration).toEqual(ended);
		});
	});

	it("says in the review that the committee seat is kept, and why", async () => {
		await withAdmin(async (tx, admin) => {
			const { deputy } = await seedDeputy(tx, { start: coordinatorSince });

			const preflight = await getEndCountryRolePreflightForAdmin(admin, {
				appointmentId: deputy.id,
				end: END,
			});

			expect(preflight.counterpartRelationId).toBeNull();
			expect(preflight.items.map((item) => item.id)).toEqual(["appointment"]);
			expect(preflight.warnings.map((warning) => warning.code)).toEqual([
				"counterpart_still_needed",
			]);
		});
	});
});

describe("retiring a unit", () => {
	async function seedWorkingGroup(tx: Transaction) {
		const unit = await seedUnit(tx, "working_group");
		const chair = await seedPersonDocument(tx);
		await seedUnitRelation(tx, {
			unitDocumentId: unit,
			relatedUnitDocumentId: await seedUnit(tx, "eric"),
			status: "is_part_of",
		});
		await seedPersonRelation(tx, {
			personDocumentId: chair,
			organisationalUnitDocumentId: unit,
			role: "is_chair_of",
		});
		return { chair, unit };
	}

	async function getUnitRelation(tx: Transaction, unitDocumentId: string) {
		const relation = await tx.query.organisationalUnitsRelations.findFirst({
			where: { unitDocumentId },
			columns: { id: true, duration: true },
		});
		assert(relation);
		return relation;
	}

	it("ends the relations of the unit", async () => {
		await withAdmin(async (tx) => {
			const { chair, unit } = await seedWorkingGroup(tx);

			const state = await retireUnitAction(
				createActionStateInitial(),
				toFormData({
					unitDocumentId: unit,
					end: END,
					"unitRelationIds.0": (await getUnitRelation(tx, unit)).id,
					"personRelationIds.0": (await getPersonRelation(tx, chair, "is_chair_of")).id,
				}),
			);

			expect(state.status, JSON.stringify(state)).toBe("success");
			expect((await getUnitRelation(tx, unit)).duration).toEqual(ended);
			expect((await getPersonRelation(tx, chair, "is_chair_of")).duration).toEqual(ended);
		});
	});

	it.each(["unit", "person"] as const)(
		"refuses to end a %s relation of another unit",
		async (kind) => {
			await withAdmin(async (tx) => {
				const { unit } = await seedWorkingGroup(tx);
				const other = await seedWorkingGroup(tx);

				const state = await retireUnitAction(
					createActionStateInitial(),
					toFormData({
						unitDocumentId: unit,
						end: END,
						...(kind === "unit"
							? { "unitRelationIds.0": (await getUnitRelation(tx, other.unit)).id }
							: {
									"personRelationIds.0": (await getPersonRelation(tx, other.chair, "is_chair_of"))
										.id,
								}),
					}),
				);

				expect(state.status, JSON.stringify(state)).toBe("error");
				expect((await getUnitRelation(tx, other.unit)).duration).toEqual({ start: START });
				expect((await getPersonRelation(tx, other.chair, "is_chair_of")).duration).toEqual({
					start: START,
				});
			});
		},
	);
});
