import { randomBytes, randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";
import { createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { and, eq } from "@/lib/db/sql";
import {
	ENDED_DURATION,
	seedCampaign,
	seedPersonDocument,
	seedPersonRelation,
	seedUnit,
	seedUnitRelation,
} from "@/test/lib/seed-relations";
import { withTransaction } from "@/test/lib/with-transaction";

/**
 * The actions under test write through the shared `db`. Route it to the test's transaction (the
 * actions' own `db.transaction` calls nest as savepoints), so everything is rolled back with it.
 */
const { currentTx, currentUser } = vi.hoisted(() => {
	const currentTx: { value: Transaction | null } = { value: null };
	const currentUser: { value: User | null } = { value: null };
	return { currentTx, currentUser };
});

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
	const adminSession = () => {
		if (currentUser.value?.role !== "admin") {
			throw new Error("REDIRECT");
		}
		return session();
	};
	return { assertAuthenticated: session, assertAdmin: adminSession };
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

const { createSocialMediaAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/_lib/create-social-media.action");
const { updateLinkedSocialMediaAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/_lib/update-linked-social-media.action");
const { deleteLinkedSocialMediaAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/_lib/delete-linked-social-media.action");
const { addEditableSocialMediaRecords } = await import("@/lib/data/social-media");
const { createDraftDocument, ensureDraftVersion, publishVersionForAdmin } =
	await import("@/lib/data/entity-lifecycle");
const { organisationalUnitsLifecycleAdapter } =
	await import("@/lib/data/organisational-units.lifecycle-adapter");

/** Runs `fn` in a rolled-back transaction that the actions write through as well. */
async function withActionTransaction(fn: (tx: Transaction) => Promise<void>): Promise<void> {
	await withTransaction(async (tx) => {
		currentTx.value = tx;
		try {
			await fn(tx);
		} finally {
			currentTx.value = null;
			currentUser.value = null;
		}
	});
}

/** Creates a user row (audit events reference it) and signs it in for the actions. */
async function signIn(
	tx: Transaction,
	role: "admin" | "user",
	personDocumentId: string | null = null,
): Promise<void> {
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
	currentUser.value = {
		id: row.id,
		role,
		personDocumentId,
		organisationalUnitDocumentId: null,
	} as unknown as User;
}

function toFormData(values: Record<string, string>): FormData {
	const formData = new FormData();
	for (const [key, value] of Object.entries(values)) {
		formData.set(key, value);
	}
	return formData;
}

type Role = (typeof schema.personRoleTypesEnum)[number];

/** Signs in a user who holds `role` for the unit. */
async function signInAs(
	tx: Transaction,
	role: Role,
	unit: string,
	duration?: { start: Date; end?: Date },
): Promise<void> {
	const person = await seedPersonDocument(tx);
	await seedPersonRelation(tx, {
		personDocumentId: person,
		organisationalUnitDocumentId: unit,
		role,
		duration,
	});
	await signIn(tx, "user", person);
}

async function seedCountry(tx: Transaction) {
	const country = await seedUnit(tx, "country");
	const consortium = await seedUnit(tx, "national_consortium");
	await seedUnitRelation(tx, {
		unitDocumentId: consortium,
		relatedUnitDocumentId: country,
		status: "is_national_consortium_of",
	});
	const institution = await seedUnit(tx, "institution");
	await seedUnitRelation(tx, {
		unitDocumentId: institution,
		relatedUnitDocumentId: country,
		status: "is_located_in",
	});
	return { country, consortium, institution };
}

async function seedAccount(tx: Transaction): Promise<string> {
	const type = await tx.query.socialMediaTypes.findFirst({
		where: { type: "website" },
		columns: { id: true },
	});
	assert(type);
	const [row] = await tx
		.insert(schema.socialMedia)
		.values({ name: "Before", url: "https://before.example.com", typeId: type.id })
		.returning({ id: schema.socialMedia.id });
	assert(row);
	return row.id;
}

/** Links the account to every version the unit has. */
async function link(tx: Transaction, socialMediaId: string, documentId: string): Promise<void> {
	const versions = await tx
		.select({ id: schema.entityVersions.id })
		.from(schema.entityVersions)
		.where(eq(schema.entityVersions.entityId, documentId));
	await tx.insert(schema.organisationalUnitsToSocialMedia).values(
		versions.map((version) => {
			return { organisationalUnitId: version.id, socialMediaId, position: 0 };
		}),
	);
}

async function getAccount(tx: Transaction, id: string) {
	const [row] = await tx
		.select({ name: schema.socialMedia.name, url: schema.socialMedia.url })
		.from(schema.socialMedia)
		.where(eq(schema.socialMedia.id, id));
	return row;
}

function update(id: string, url = "https://after.example.com") {
	return updateLinkedSocialMediaAction(
		createActionStateInitial(),
		toFormData({ id, name: "After", url, type: "website" }),
	);
}

function create(url = "https://new.example.com") {
	return createSocialMediaAction(
		createActionStateInitial(),
		toFormData({ name: "New", url, type: "website" }),
	);
}

/** What the forms offer, and what the actions do when they are called regardless. */
async function expectNoAccess(tx: Transaction, id: string): Promise<void> {
	const user = currentUser.value;
	assert(user);
	const before = await getAccount(tx, id);

	const [item] = await addEditableSocialMediaRecords(user, [{ id, name: "Before" }]);
	expect(item?.editableRecord).toBeUndefined();

	expect(await isRefused(() => update(id))).toBe(true);
	expect(await isRefused(() => deleteLinkedSocialMediaAction(id))).toBe(true);
	expect(await getAccount(tx, id)).toStrictEqual(before);
}

/** The wrapper reports the mocked redirect of a refused call as an error. */
async function isRefused(action: () => Promise<{ status: string }>): Promise<boolean> {
	const state = await action();
	return state.status === "error";
}

async function expectAccess(tx: Transaction, id: string): Promise<void> {
	const user = currentUser.value;
	assert(user);

	const [item] = await addEditableSocialMediaRecords(user, [{ id, name: "Before" }]);
	expect(item?.editableRecord).toMatchObject({ url: "https://before.example.com" });

	const updated = await update(id);
	expect(updated.status, JSON.stringify(updated)).toBe("success");
	expect(await getAccount(tx, id)).toStrictEqual({
		name: "After",
		url: "https://after.example.com",
	});

	const deleted = await deleteLinkedSocialMediaAction(id);
	expect(deleted.status, JSON.stringify(deleted)).toBe("success");
	expect(await getAccount(tx, id)).toBeUndefined();
}

describe("creating social media from a form", () => {
	it.each([
		["national_coordinator", "country"],
		["national_coordinator_deputy", "country"],
		["is_chair_of", "working_group"],
		["is_vice_chair_of", "working_group"],
	] as const)("is open to %s of a %s", async (role, type) => {
		await withActionTransaction(async (tx) => {
			await signInAs(tx, role, await seedUnit(tx, type));

			const state = await create();

			assert(state.status === "success", JSON.stringify(state));
			expect(await getAccount(tx, state.data.id)).toStrictEqual({
				name: "New",
				url: "https://new.example.com",
			});
		});
	});

	it.each([
		["national_representative", "country"],
		["is_member_of", "working_group"],
		["is_chair_of", "governance_body"],
	] as const)("is refused to %s of a %s", async (role, type) => {
		await withActionTransaction(async (tx) => {
			await signInAs(tx, role, await seedUnit(tx, type));

			expect(await isRefused(() => create())).toBe(true);
		});
	});

	it("is refused once the role has ended", async () => {
		await withActionTransaction(async (tx) => {
			await signInAs(tx, "national_coordinator", await seedUnit(tx, "country"), ENDED_DURATION);

			expect(await isRefused(() => create())).toBe(true);
		});
	});

	it("accepts web addresses only", async () => {
		await withActionTransaction(async (tx) => {
			await signIn(tx, "admin");

			const state = await create("ftp://example.com");

			assert(state.status === "error");
			expect(state.validationErrors).toHaveProperty("url");
		});
	});
});

describe("editing and deleting social media from a form", () => {
	it("is open to coordinators for their national consortium", async () => {
		await withActionTransaction(async (tx) => {
			const { country, consortium } = await seedCountry(tx);
			const account = await seedAccount(tx);
			await link(tx, account, consortium);
			await signInAs(tx, "national_coordinator", country);

			await expectAccess(tx, account);
		});
	});

	it("is open to coordinators for institutions in their country", async () => {
		await withActionTransaction(async (tx) => {
			const { country, consortium, institution } = await seedCountry(tx);
			const account = await seedAccount(tx);
			await link(tx, account, consortium);
			await link(tx, account, institution);
			await signInAs(tx, "national_coordinator", country);

			await expectAccess(tx, account);
		});
	});

	it("is open to chairs for their working group", async () => {
		await withActionTransaction(async (tx) => {
			const group = await seedUnit(tx, "working_group");
			const account = await seedAccount(tx);
			await link(tx, account, group);
			await signInAs(tx, "is_chair_of", group);

			await expectAccess(tx, account);
		});
	});

	it("deletes the links of the published version as well", async () => {
		await withActionTransaction(async (tx) => {
			const group = await seedUnit(tx, "working_group");
			await publishVersionForAdmin(
				{ role: "admin" },
				tx,
				group,
				organisationalUnitsLifecycleAdapter,
			);
			await ensureDraftVersion(tx, group, organisationalUnitsLifecycleAdapter);
			const account = await seedAccount(tx);
			await link(tx, account, group);
			await signInAs(tx, "is_chair_of", group);

			const links = () =>
				tx
					.select({ id: schema.organisationalUnitsToSocialMedia.id })
					.from(schema.organisationalUnitsToSocialMedia)
					.where(eq(schema.organisationalUnitsToSocialMedia.socialMediaId, account));
			expect(await links()).toHaveLength(2);

			const state = await deleteLinkedSocialMediaAction(account);

			expect(state.status, JSON.stringify(state)).toBe("success");
			expect(await links()).toHaveLength(0);
		});
	});

	it("records who changed and deleted the account", async () => {
		await withActionTransaction(async (tx) => {
			const group = await seedUnit(tx, "working_group");
			const account = await seedAccount(tx);
			await link(tx, account, group);
			await signInAs(tx, "is_chair_of", group);

			await update(account);
			await deleteLinkedSocialMediaAction(account);

			const events = await tx
				.select({
					action: schema.auditLogs.action,
					actorUserId: schema.auditLogs.actorUserId,
					subjectLabel: schema.auditLogs.subjectLabel,
				})
				.from(schema.auditLogs)
				.where(
					and(
						eq(schema.auditLogs.subjectType, "social_media"),
						eq(schema.auditLogs.subjectId, account),
					),
				);
			const actorUserId = currentUser.value?.id;
			expect(events).toHaveLength(2);
			expect(events).toContainEqual({ action: "update", actorUserId, subjectLabel: "After" });
			expect(events).toContainEqual({ action: "delete", actorUserId, subjectLabel: "After" });
		});
	});

	it("is refused to members of the working group", async () => {
		await withActionTransaction(async (tx) => {
			const group = await seedUnit(tx, "working_group");
			const account = await seedAccount(tx);
			await link(tx, account, group);
			await signInAs(tx, "is_member_of", group);

			await expectNoAccess(tx, account);
		});
	});

	it("is refused for an account which another unit uses too", async () => {
		await withActionTransaction(async (tx) => {
			const { country, consortium } = await seedCountry(tx);
			const other = await seedCountry(tx);
			const account = await seedAccount(tx);
			await link(tx, account, consortium);
			await link(tx, account, other.consortium);
			await signInAs(tx, "national_coordinator", country);

			await expectNoAccess(tx, account);
		});
	});

	it("is refused for an account which a project uses too", async () => {
		await withActionTransaction(async (tx) => {
			const { country, consortium } = await seedCountry(tx);
			const account = await seedAccount(tx);
			await link(tx, account, consortium);
			const scope = await tx.query.projectScopes.findFirst({ columns: { id: true } });
			const entityType = await tx.query.entityTypes.findFirst({
				where: { type: "projects" },
				columns: { id: true },
			});
			assert(scope);
			assert(entityType);
			const { versionId } = await createDraftDocument(tx, entityType.id, `test-${randomUUID()}`);
			await tx.insert(schema.projects).values({
				id: versionId,
				name: "Project",
				scopeId: scope.id,
				duration: { start: new Date("2020-01-01") },
			});
			await tx
				.insert(schema.projectsToSocialMedia)
				.values({ projectId: versionId, socialMediaId: account, position: 0 });
			await signInAs(tx, "national_coordinator", country);

			await expectNoAccess(tx, account);
		});
	});

	it("is refused for an account which nothing uses", async () => {
		await withActionTransaction(async (tx) => {
			const { country } = await seedCountry(tx);
			const account = await seedAccount(tx);
			await signInAs(tx, "national_coordinator", country);

			await expectNoAccess(tx, account);
		});
	});

	it("is refused for an account which another country has reported", async () => {
		await withActionTransaction(async (tx) => {
			const { country, consortium } = await seedCountry(tx);
			const other = await seedCountry(tx);
			const account = await seedAccount(tx);
			await link(tx, account, consortium);
			await report(tx, account, other.country);
			await signInAs(tx, "national_coordinator", country);

			await expectNoAccess(tx, account);
		});
	});

	it("keeps an account which the own country has reported", async () => {
		await withActionTransaction(async (tx) => {
			const { country, consortium } = await seedCountry(tx);
			const account = await seedAccount(tx);
			await link(tx, account, consortium);
			await report(tx, account, country);
			await signInAs(tx, "national_coordinator", country);

			const updated = await update(account);
			expect(updated.status, JSON.stringify(updated)).toBe("success");

			const deleted = await deleteLinkedSocialMediaAction(account);
			expect(deleted.status).toBe("error");
			expect(await getAccount(tx, account)).toMatchObject({ name: "After" });
		});
	});
});

async function report(tx: Transaction, socialMediaId: string, country: string): Promise<void> {
	const [row] = await tx
		.insert(schema.countryReports)
		.values({ campaignId: await seedCampaign(tx), countryDocumentId: country, status: "draft" })
		.returning({ id: schema.countryReports.id });
	assert(row);
	await tx
		.insert(schema.countryReportSocialMedia)
		.values({ countryReportId: row.id, socialMediaId });
}
