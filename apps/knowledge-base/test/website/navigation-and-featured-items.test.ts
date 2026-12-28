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

const { updateFeaturedItemsAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/website/featured/_lib/update-featured-items.action");
const { createNavigationItemAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/website/navigation/_lib/create-navigation-item.action");
const { deleteNavigationItemAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/website/navigation/_lib/delete-navigation-item.action");
const { moveNavigationItemAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/website/navigation/_lib/move-navigation-item.action");
const { createPublishedDocument } = await import("@/lib/data/entity-lifecycle");
const { getNavigationForAdmin } = await import("@/lib/data/navigation");
const { getFeaturedItemIdsForAdmin } = await import("@/lib/data/site-metadata");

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

describe("the order of navigation items", () => {
	async function seedMenu(tx: Transaction): Promise<string> {
		const [menu] = await tx
			.insert(schema.navigationMenus)
			.values({ name: `menu-${randomUUID()}` })
			.returning({ id: schema.navigationMenus.id });
		assert(menu);
		return menu.id;
	}

	async function addItem(menuId: string, label: string, parentId?: string): Promise<void> {
		const state = await createNavigationItemAction(
			createActionStateInitial(),
			toFormData({
				menuId,
				label,
				href: "https://example.com",
				...(parentId != null ? { parentId } : {}),
			}),
		);
		expect(state.status, JSON.stringify(state)).toBe("success");
	}

	async function getItemId(tx: Transaction, menuId: string, label: string): Promise<string> {
		const item = await tx.query.navigationItems.findFirst({
			where: { menuId, label },
			columns: { id: true },
		});
		assert(item);
		return item.id;
	}

	/** The labels in the order the dashboard shows them, which sorts by position. */
	async function getLabels(admin: User, menuId: string, parentId: string | null = null) {
		const { menus } = await getNavigationForAdmin(admin);
		const items = menus.find((menu) => menu.id === menuId)?.items ?? [];
		return items
			.filter((item) => item.parentId === parentId)
			.toSorted((a, b) => a.position - b.position)
			.map((item) => item.label);
	}

	it("can be changed after an item was deleted and another one added", async () => {
		await withAdmin(async (tx, admin) => {
			const menuId = await seedMenu(tx);
			for (const label of ["First", "Second", "Third"]) {
				await addItem(menuId, label);
			}
			await deleteNavigationItemAction(await getItemId(tx, menuId, "First"));
			await addItem(menuId, "Fourth");
			expect(await getLabels(admin, menuId)).toEqual(["Second", "Third", "Fourth"]);

			await moveNavigationItemAction(await getItemId(tx, menuId, "Fourth"), "up");
			expect(await getLabels(admin, menuId)).toEqual(["Second", "Fourth", "Third"]);

			await moveNavigationItemAction(await getItemId(tx, menuId, "Second"), "down");
			expect(await getLabels(admin, menuId)).toEqual(["Fourth", "Second", "Third"]);
		});
	});

	it("is kept for each submenu on its own", async () => {
		await withAdmin(async (tx, admin) => {
			const menuId = await seedMenu(tx);
			await addItem(menuId, "Link");
			const [submenu] = await tx
				.insert(schema.navigationItems)
				.values({ menuId, label: "Submenu", position: 1 })
				.returning({ id: schema.navigationItems.id });
			assert(submenu);
			await addItem(menuId, "First child", submenu.id);
			await addItem(menuId, "Second child", submenu.id);

			await moveNavigationItemAction(await getItemId(tx, menuId, "Second child"), "up");

			expect(await getLabels(admin, menuId)).toEqual(["Link", "Submenu"]);
			expect(await getLabels(admin, menuId, submenu.id)).toEqual(["Second child", "First child"]);
		});
	});

	/** Such items exist already, from adding an item after deleting another one. */
	it("can be changed when items share a position", async () => {
		await withAdmin(async (tx, admin) => {
			const menuId = await seedMenu(tx);
			await tx.insert(schema.navigationItems).values(
				["First", "Second", "Third"].map((label) => {
					return { menuId, label, href: "https://example.com", position: 2 };
				}),
			);

			// Without an order, the database returns the items which were written last at the end.
			for (const label of ["Second", "First"]) {
				await tx
					.update(schema.navigationItems)
					.set({ label })
					.where(eq(schema.navigationItems.id, await getItemId(tx, menuId, label)));
			}
			expect.soft(await getLabels(admin, menuId)).toEqual(["First", "Second", "Third"]);

			await moveNavigationItemAction(await getItemId(tx, menuId, "Third"), "up");

			expect(await getLabels(admin, menuId)).toEqual(["First", "Third", "Second"]);
		});
	});

	it("does not change when an item is moved beyond the end", async () => {
		await withAdmin(async (tx, admin) => {
			const menuId = await seedMenu(tx);
			await addItem(menuId, "First");
			await addItem(menuId, "Second");

			await moveNavigationItemAction(await getItemId(tx, menuId, "First"), "up");
			await moveNavigationItemAction(await getItemId(tx, menuId, "Second"), "down");

			expect(await getLabels(admin, menuId)).toEqual(["First", "Second"]);
		});
	});
});

describe("featured items which were deleted", () => {
	async function seedPublished(tx: Transaction, type: "events" | "news"): Promise<string> {
		const entityType = await tx.query.entityTypes.findFirst({
			where: { type },
			columns: { id: true },
		});
		assert(entityType);
		const { versionId: id } = await createPublishedDocument(
			tx,
			entityType.id,
			`${type}-${randomUUID()}`,
		);
		return id;
	}

	it("do not prevent the form from being saved", async () => {
		await withAdmin(async (tx, admin) => {
			const news = [await seedPublished(tx, "news"), await seedPublished(tx, "news")];
			const event = await seedPublished(tx, "events");
			const featuredItemIds = {
				// Not in the order they were created, which must be kept.
				news: [news[1]!, randomUUID(), news[0]!],
				events: [randomUUID(), event],
			};
			await tx
				.insert(schema.siteMetadata)
				.values({ id: 1, name: "Test", shortName: "Test", description: "Test", featuredItemIds })
				.onConflictDoUpdate({ target: schema.siteMetadata.id, set: { featuredItemIds } });

			const { featuredEventIds, featuredNewsIds } = await getFeaturedItemIdsForAdmin(admin);
			expect.soft(featuredNewsIds).toEqual([news[1], news[0]]);
			expect.soft(featuredEventIds).toEqual([event]);

			// The form sends back what it was given.
			const state = await updateFeaturedItemsAction(
				createActionStateInitial(),
				toFormData(
					Object.fromEntries<string>([
						...featuredNewsIds.map((id, index): [string, string] => [
							`featuredNewsIds.${String(index)}`,
							id,
						]),
						...featuredEventIds.map((id, index): [string, string] => [
							`featuredEventIds.${String(index)}`,
							id,
						]),
					]),
				),
			);
			expect.soft(state.status, JSON.stringify(state)).toBe("success");

			const [saved] = await tx
				.select({ featuredItemIds: schema.siteMetadata.featuredItemIds })
				.from(schema.siteMetadata)
				.where(eq(schema.siteMetadata.id, 1));
			expect.soft(saved?.featuredItemIds).toEqual({ news: [news[1], news[0]], events: [event] });
		});
	});
});
