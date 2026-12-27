import { randomBytes, randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";
import { type ActionState, createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { describe, expect, it, vi } from "vitest";

import type * as AssetsModule from "@/lib/data/assets";
import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import {
	ACTIVE_DURATION,
	entityTypeId,
	roleTypeId,
	seedPersonDocument,
	seedPersonRelation,
	seedUnit,
	seedUnitRelation,
	statusId,
} from "@/test/lib/seed-relations";
import { withTransaction } from "@/test/lib/with-transaction";

/**
 * While an admin acts as someone else, the audit log has to name both. Most actions leave that to
 * their wrapper; the ones here write their entry themselves.
 */
const { caller, currentTx, uploadAsset } = vi.hoisted(() => {
	const currentTx: { value: Transaction | null } = { value: null };
	const caller: { realUser: User | null; user: User | null } = { realUser: null, user: null };
	return { caller, currentTx, uploadAsset: vi.fn() };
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
	return {
		assertAuthenticated: () =>
			Promise.resolve({ ...caller, isImpersonating: caller.user !== caller.realUser }),
	};
});

vi.mock("@/lib/data/assets", async (importOriginal) => {
	return { ...(await importOriginal<typeof AssetsModule>()), uploadAsset };
});

vi.mock("@/lib/auth/asset-permissions", () => {
	return { canUploadAssets: vi.fn().mockResolvedValue(true) };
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
	return {
		redirect: () => {
			throw new Error("REDIRECT");
		},
	};
});

vi.mock("@/lib/webhook/dispatch-webhook", () => {
	return { dispatchWebhook: vi.fn().mockResolvedValue(undefined) };
});

const { createContributionAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/_lib/create-contribution.action");
const { updateContributionAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/_lib/update-contribution.action");
const { createDelegatedUnitRelationAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/countries/[code]/edit/_lib/create-delegated-unit-relation.action");
const { updateDelegatedUnitRelationAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/countries/[code]/edit/_lib/update-delegated-unit-relation.action");
const { uploadImageAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/website/assets/_lib/upload-image.action");

interface Scenario {
	/** The country coordinated by the user who is acted as. */
	countryDocumentId: string;
	tx: Transaction;
}

async function seedUser(
	tx: Transaction,
	role: "admin" | "user",
	personDocumentId: string | null = null,
): Promise<User> {
	const [row] = await tx
		.insert(schema.users)
		.values({
			email: `${randomUUID()}@example.com`,
			name: `test-${role}`,
			passwordHash: "not-a-real-hash",
			twoFactorRecoveryCode: randomBytes(16),
			role,
			isEmailVerified: true,
		})
		.returning({ id: schema.users.id });
	assert(row);

	return {
		id: row.id,
		role,
		personDocumentId,
		organisationalUnitDocumentId: null,
	} as unknown as User;
}

function toFormData(values: Record<string, File | string>): FormData {
	const formData = new FormData();
	for (const [key, value] of Object.entries(values)) {
		formData.set(key, value);
	}
	return formData;
}

/** The institution's relation to the ERIC, as a coordinator edits it. */
async function getPartnerRelation({ countryDocumentId, tx }: Scenario) {
	const institutionDocumentId = await seedUnit(tx, "institution");
	await seedUnitRelation(tx, {
		unitDocumentId: institutionDocumentId,
		relatedUnitDocumentId: countryDocumentId,
		status: "is_located_in",
	});
	const eric = await tx.query.entities.findFirst({
		where: { slug: "dariah-eu", typeId: await entityTypeId(tx, "organisational_units") },
		columns: { id: true },
	});

	return {
		unitDocumentId: institutionDocumentId,
		relatedUnitDocumentId: eric?.id ?? (await seedUnit(tx, "eric", "dariah-eu")),
		statusId: await statusId(tx, "is_partner_institution_of"),
	};
}

async function getPersonRelation({ countryDocumentId, tx }: Scenario) {
	return {
		personDocumentId: await seedPersonDocument(tx),
		organisationalUnitDocumentId: countryDocumentId,
		roleTypeId: await roleTypeId(tx, "national_representative"),
	};
}

const actions: Array<
	[name: string, run: (scenario: Scenario) => Promise<ActionState<unknown, object>>]
> = [
	[
		"adding a person's relation",
		async (scenario) =>
			createContributionAction(
				createActionStateInitial(),
				toFormData({ ...(await getPersonRelation(scenario)), "duration.start": "2020-01-01" }),
			),
	],
	[
		"changing a person's relation",
		async (scenario) => {
			const relation = await getPersonRelation(scenario);
			const [row] = await scenario.tx
				.insert(schema.personsToOrganisationalUnits)
				.values({ ...relation, duration: ACTIVE_DURATION })
				.returning({ id: schema.personsToOrganisationalUnits.id });
			assert(row);

			return updateContributionAction(
				createActionStateInitial(),
				toFormData({ ...relation, id: row.id, "duration.start": "2021-01-01" }),
			);
		},
	],
	[
		"adding an institution's relation",
		async (scenario) =>
			createDelegatedUnitRelationAction(
				createActionStateInitial(),
				toFormData({ ...(await getPartnerRelation(scenario)), "duration.start": "2020-01-01" }),
			),
	],
	[
		"changing an institution's relation",
		async (scenario) => {
			const { statusId, ...relation } = await getPartnerRelation(scenario);
			const [row] = await scenario.tx
				.insert(schema.organisationalUnitsRelations)
				.values({ ...relation, status: statusId, duration: ACTIVE_DURATION })
				.returning({ id: schema.organisationalUnitsRelations.id });
			assert(row);

			return updateDelegatedUnitRelationAction(
				createActionStateInitial(),
				toFormData({ ...relation, id: row.id, statusId, "duration.start": "2021-01-01" }),
			);
		},
	],
	[
		"uploading an image",
		async () => {
			uploadAsset.mockResolvedValue({ id: randomUUID(), key: "images/test.png" });

			return uploadImageAction(
				createActionStateInitial(),
				toFormData({
					file: new File(["test"], "test.png", { type: "image/png" }),
					label: "Test",
					prefix: "images",
				}),
			);
		},
	],
];

/** Runs an action as a national coordinator, and checks the entries it adds to the audit log. */
async function checkAuditEntries(
	run: (scenario: Scenario) => Promise<ActionState<unknown, object>>,
	isImpersonating: boolean,
	check: (
		entries: Array<{ actorUserId: string | null; impersonatedByUserId: string | null }>,
		users: { coordinator: User; admin: User },
	) => void,
): Promise<void> {
	await withTransaction(async (tx) => {
		currentTx.value = tx;

		try {
			const countryDocumentId = await seedUnit(tx, "country");
			const personDocumentId = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId,
				organisationalUnitDocumentId: countryDocumentId,
				role: "national_coordinator",
			});
			const coordinator = await seedUser(tx, "user", personDocumentId);
			const admin = await seedUser(tx, "admin");
			caller.user = coordinator;
			caller.realUser = isImpersonating ? admin : coordinator;

			const state = await run({ countryDocumentId, tx });
			expect(state.status, JSON.stringify(state)).toBe("success");

			const entries = await tx
				.select({
					actorUserId: schema.auditLogs.actorUserId,
					impersonatedByUserId: schema.auditLogs.impersonatedByUserId,
				})
				.from(schema.auditLogs)
				.where(eq(schema.auditLogs.actorUserId, coordinator.id));
			check(entries, { admin, coordinator });
		} finally {
			currentTx.value = null;
			caller.user = null;
			caller.realUser = null;
		}
	});
}

describe("audit log", () => {
	it.each(actions)("names the admin acting as someone else when %s", async (_name, run) => {
		await checkAuditEntries(run, true, (entries, { admin, coordinator }) => {
			expect(entries).toEqual([{ actorUserId: coordinator.id, impersonatedByUserId: admin.id }]);
		});
	});

	it.each(actions)("names only the user themselves when %s", async (_name, run) => {
		await checkAuditEntries(run, false, (entries, { coordinator }) => {
			expect(entries).toEqual([{ actorUserId: coordinator.id, impersonatedByUserId: null }]);
		});
	});
});
