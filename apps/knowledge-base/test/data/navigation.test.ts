import { randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { entityTypeId, makeUser } from "@/test/lib/seed-relations";
import { withTransaction } from "@/test/lib/with-transaction";

/** Routes the shared `db` to the test's transaction, so everything is rolled back with it. */
const { currentTx } = vi.hoisted(() => {
	const currentTx: { value: Transaction | null } = { value: null };
	return { currentTx };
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

vi.mock("next-intl/server", () => {
	return {
		getLocale: vi.fn().mockResolvedValue("en"),
		getExtracted: vi.fn().mockResolvedValue((key: string) => key),
	};
});

vi.mock("@/lib/navigation/navigation", () => {
	return { redirect: vi.fn() };
});

const { createPublishedDocument, getDocumentVersions } =
	await import("@/lib/data/entity-lifecycle");
const { getNavigationForAdmin } = await import("@/lib/data/navigation");
const { getPersonEditDataForAdmin } = await import("@/lib/data/persons");

const admin = makeUser({ role: "admin" });

async function withDb(fn: (tx: Transaction) => Promise<void>): Promise<void> {
	await withTransaction(async (tx) => {
		currentTx.value = tx;
		try {
			await fn(tx);
		} finally {
			currentTx.value = null;
		}
	});
}

async function seedPage(tx: Transaction, slug = `page-${randomUUID()}`) {
	const type = await tx.query.entityTypes.findFirst({
		where: { type: "pages" },
		columns: { id: true },
	});
	assert(type);

	const { documentId, versionId } = await createPublishedDocument(tx, type.id, slug);
	const title = `Page ${documentId}`;
	await tx.insert(schema.pages).values({
		id: versionId,
		title,
		summary: "Summary",
		publicationDate: new Date("2025-01-15T00:00:00.000Z"),
	});

	return { documentId, title };
}

describe("navigation items linking to an entity", () => {
	it("offers document ids, which is what a navigation item refers to", async () => {
		await withDb(async (tx) => {
			const page = await seedPage(tx);

			const { entities } = await getNavigationForAdmin(admin);
			const option = entities.find((entity) => entity.title === page.title);

			expect(option?.id).toBe(page.documentId);
		});
	});

	it("shows the title of the linked entity", async () => {
		await withDb(async (tx) => {
			const page = await seedPage(tx);
			const [menu] = await tx
				.insert(schema.navigationMenus)
				.values({ name: `menu-${randomUUID()}` })
				.returning({ id: schema.navigationMenus.id });
			assert(menu);
			await tx
				.insert(schema.navigationItems)
				.values({ menuId: menu.id, label: "Item", entityId: page.documentId });

			const { menus } = await getNavigationForAdmin(admin);
			const [item] = menus.find((candidate) => candidate.id === menu.id)?.items ?? [];

			expect(item?.entityTitle).toBe(page.title);
		});
	});
});

describe("editing a person whose slug is also used by another type of entity", () => {
	it("opens the person and leaves the other entity alone", async () => {
		await withDb(async (tx) => {
			const slug = `shared-slug-${randomUUID()}`;
			const page = await seedPage(tx, slug);
			const { documentId, versionId } = await createPublishedDocument(
				tx,
				await entityTypeId(tx, "persons"),
				slug,
			);
			await tx
				.insert(schema.persons)
				.values({ id: versionId, name: "Jane Doe", sortName: "Doe, Jane" });

			const data = await getPersonEditDataForAdmin(admin, slug);

			expect(data?.documentId).toBe(documentId);
			expect(await getDocumentVersions(tx, page.documentId)).toMatchObject({ draftId: null });
		});
	});
});
