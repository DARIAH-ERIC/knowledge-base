import { randomBytes, randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";
import { createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { withTransaction } from "@/test/lib/with-transaction";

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

const { updateAssetMetadataAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/website/assets/_lib/update-asset-metadata.action");
const { createDocumentPolicyGroupAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/website/documents-policies/_lib/create-document-policy-group.action");
const { moveDocumentOrPolicyAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/website/documents-policies/_lib/move-document-or-policy.action");
const { moveDocumentPolicyGroupAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/website/documents-policies/_lib/move-document-policy-group.action");
const { updateDocumentOrPolicyDetailsAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/website/documents-policies/_lib/update-document-or-policy-details.action");
const { updateDocumentPolicyGroupAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/website/documents-policies/_lib/update-document-policy-group.action");
const { getAuditLogEntriesForAdmin } = await import("@/lib/data/audit-log");
const { createDraftDocument } = await import("@/lib/data/entity-lifecycle");
const { db } = await import("@/lib/db");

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

async function createEntry(
	tx: Transaction,
	title: string,
): Promise<{ documentId: string; versionId: string }> {
	const type = await tx.query.entityTypes.findFirst({
		where: { type: "documents_policies" },
		columns: { id: true },
	});
	assert(type);
	const { documentId, versionId } = await createDraftDocument(tx, type.id, `test-${randomUUID()}`);
	await tx
		.insert(schema.documentsPolicies)
		.values({ id: versionId, title, linkUrl: "https://example.com", position: 0 });
	return { documentId, versionId };
}

async function createGroup(tx: Transaction, label: string): Promise<string> {
	const [group] = await tx
		.insert(schema.documentPolicyGroups)
		.values({ label, position: 1000 })
		.returning({ id: schema.documentPolicyGroups.id });
	assert(group);
	return group.id;
}

/** What the audit log lists for a search. */
async function searchAuditLog(admin: User, q: string) {
	const { data } = await getAuditLogEntriesForAdmin(admin, { limit: 10, offset: 0, q });
	return data.map(({ action, subjectId, subjectLabel }) => {
		return { action, subjectId, subjectLabel };
	});
}

describe("the audit log entries of documents and policies", () => {
	it("have the title after a quick edit", async () => {
		await withAdmin(async (tx, admin) => {
			const { documentId, versionId } = await createEntry(tx, "Before");
			const title = `Statutes ${randomUUID()}`;

			const state = await updateDocumentOrPolicyDetailsAction(
				createActionStateInitial(),
				toFormData({ id: versionId, title, kind: "link", linkUrl: "https://example.com" }),
			);

			expect(state).toMatchObject({ status: "success" });
			expect(await searchAuditLog(admin, title)).toEqual([
				{ action: "update", subjectId: documentId, subjectLabel: title },
			]);
		});
	});

	it("have the title after moving an entry", async () => {
		await withAdmin(async (tx, admin) => {
			const title = `Statutes ${randomUUID()}`;
			const { documentId, versionId } = await createEntry(tx, title);

			await moveDocumentOrPolicyAction(versionId, "up");

			expect(await searchAuditLog(admin, title)).toEqual([
				{ action: "update", subjectId: documentId, subjectLabel: title },
			]);
		});
	});

	it("have the name of a new group", async () => {
		await withAdmin(async (_tx, admin) => {
			const label = `Group ${randomUUID()}`;

			const state = await createDocumentPolicyGroupAction(
				createActionStateInitial(),
				toFormData({ label }),
			);

			expect(state).toMatchObject({ status: "success" });
			expect(await searchAuditLog(admin, label)).toMatchObject([
				{ action: "create", subjectLabel: label },
			]);
		});
	});

	it("have the name of a renamed group", async () => {
		await withAdmin(async (tx, admin) => {
			const id = await createGroup(tx, "Before");
			const label = `Group ${randomUUID()}`;

			const state = await updateDocumentPolicyGroupAction(
				createActionStateInitial(),
				toFormData({ id, label }),
			);

			expect(state).toMatchObject({ status: "success" });
			expect(await searchAuditLog(admin, label)).toEqual([
				{ action: "update", subjectId: id, subjectLabel: label },
			]);
		});
	});

	it("have the name of a moved group", async () => {
		await withAdmin(async (tx, admin) => {
			const label = `Group ${randomUUID()}`;
			const id = await createGroup(tx, label);

			await moveDocumentPolicyGroupAction(id, "up");

			expect(await searchAuditLog(admin, label)).toEqual([
				{ action: "update", subjectId: id, subjectLabel: label },
			]);
		});
	});

	it("have the name of a group when it was not recorded", async () => {
		await withAdmin(async (tx, admin) => {
			const label = `Group ${randomUUID()}`;
			const id = await createGroup(tx, label);
			await tx
				.insert(schema.auditLogs)
				.values({ action: "update", subjectType: "documents_policies", subjectId: id });

			expect(await searchAuditLog(admin, label)).toEqual([
				{ action: "update", subjectId: id, subjectLabel: label },
			]);
		});
	});
});

describe("the details of an image", () => {
	/**
	 * Not in the shared transaction of the other tests: whether the change is written in the
	 * transaction of the action only shows when the action has its own.
	 */
	it("are not changed when the audit log entry cannot be written", async () => {
		const [asset] = await db
			.insert(schema.assets)
			.values({ key: `test/${randomUUID()}.jpg`, label: "Before", mimeType: "image/jpeg" })
			.returning({ id: schema.assets.id });
		assert(asset);
		/** There is no such user, which the database rejects for an audit log entry. */
		currentUser.value = { id: randomUUID(), role: "admin" } as unknown as User;

		try {
			const state = await updateAssetMetadataAction(
				createActionStateInitial(),
				toFormData({ id: asset.id, label: "After" }),
			);

			expect(state).toMatchObject({ status: "error" });
			const [saved] = await db
				.select({ label: schema.assets.label })
				.from(schema.assets)
				.where(eq(schema.assets.id, asset.id));
			expect(saved).toEqual({ label: "Before" });
		} finally {
			currentUser.value = null;
			await db.delete(schema.assets).where(eq(schema.assets.id, asset.id));
		}
	});
});
