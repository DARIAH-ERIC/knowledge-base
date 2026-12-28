import * as schema from "@dariah-eric/database/schema";
import { faker as f } from "@faker-js/faker";
import { v7 as uuidv7 } from "uuid";
import { describe, expect, it } from "vitest";

import type { Database } from "@/middlewares/db";
import { eq } from "@/services/db/sql";
import { createTestClient } from "~/test/lib/create-test-client";
import { withTransaction } from "~/test/lib/with-transaction";

async function seed(db: Database) {
	const menuId = uuidv7();
	const menuName = f.word.noun();

	const parentItemId = uuidv7();
	const parentItemLabel = f.lorem.word();

	const childItemId = uuidv7();
	const childItemLabel = f.lorem.word();
	const childItemHref = f.internet.url();

	await db.insert(schema.navigationMenus).values({
		id: menuId,
		name: menuName,
	});

	await db.insert(schema.navigationItems).values([
		{
			id: parentItemId,
			menuId,
			parentId: null,
			label: parentItemLabel,
			href: null,
			position: 0,
		},
		{
			id: childItemId,
			menuId,
			parentId: parentItemId,
			label: childItemLabel,
			href: childItemHref,
			position: 0,
		},
	]);

	return {
		menuId,
		menuName,
		parentItemId,
		parentItemLabel,
		childItemId,
		childItemLabel,
		childItemHref,
	};
}

async function seedWithWorkingGroupEntity(db: Database) {
	const [status, entityType, organisationalUnitType] = await Promise.all([
		db.query.entityStatus.findFirst({ columns: { id: true }, where: { type: "published" } }),
		db.query.entityTypes.findFirst({
			columns: { id: true },
			where: { type: "organisational_units" },
		}),
		db.query.organisationalUnitTypes.findFirst({
			columns: { id: true },
			where: { type: "working_group" },
		}),
	]);

	expect(status).toBeDefined();
	expect(entityType).toBeDefined();
	expect(organisationalUnitType).toBeDefined();

	const menuId = uuidv7();
	const itemId = uuidv7();
	const entityId = uuidv7();
	const versionId = uuidv7();
	const menuName = f.word.noun();
	const label = f.lorem.word();
	const slug = `working-group-${uuidv7()}`;

	await db.insert(schema.navigationMenus).values({
		id: menuId,
		name: menuName,
	});

	await db.insert(schema.entities).values({
		id: entityId,
		slug,
		typeId: entityType!.id,
	});

	await db.insert(schema.entityVersions).values({
		id: versionId,
		entityId,
		statusId: status!.id,
	});

	await db.insert(schema.organisationalUnits).values({
		id: versionId,
		name: label,
		typeId: organisationalUnitType!.id,
	});

	await db.insert(schema.navigationItems).values({
		id: itemId,
		menuId,
		parentId: null,
		label,
		href: null,
		entityId,
		position: 0,
	});

	return { menuName, label, slug };
}

describe("navigation", () => {
	describe("GET /api/navigation", () => {
		it("should return items which share a position in the order they were created", async () => {
			await withTransaction(async (db) => {
				const client = createTestClient(db);
				const menuId = uuidv7();
				const name = `menu-${menuId}`;
				const items = ["First", "Second", "Third"].map((label) => {
					return { id: uuidv7(), menuId, label, href: "https://example.com", position: 1 };
				});
				await db.insert(schema.navigationMenus).values({ id: menuId, name });
				await db.insert(schema.navigationItems).values(items.toReversed());

				const response = await client.navigation.$get({ query: { menu: name } });
				expect(response.status).toBe(200);
				const data = await response.json();

				expect(data[0]?.items.map((item) => item.label)).toEqual(["First", "Second", "Third"]);
			});
		});

		it("should return all navigation menus with items tree", async () => {
			await withTransaction(async (db) => {
				const client = createTestClient(db);

				const { menuName, parentItemLabel, childItemLabel, childItemHref } = await seed(db);

				const response = await client.navigation.$get({ query: {} });

				expect(response.status).toBe(200);

				const data = await response.json();

				expect(data).toEqual(
					expect.arrayContaining([
						expect.objectContaining({
							name: menuName,
							// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
							items: expect.arrayContaining([
								expect.objectContaining({
									kind: "submenu",
									label: parentItemLabel,
									children: [
										expect.objectContaining({
											kind: "link",
											label: childItemLabel,
											href: childItemHref,
										}),
									],
								}),
							]),
						}),
					]),
				);
			});
		});

		it("should filter by menu name", async () => {
			await withTransaction(async (db) => {
				const client = createTestClient(db);

				const { menuName, parentItemLabel } = await seed(db);

				const response = await client.navigation.$get({ query: { menu: menuName } });

				expect(response.status).toBe(200);

				const data = await response.json();

				expect(data).toHaveLength(1);
				expect(data[0]).toMatchObject({ name: menuName });
				expect(data[0]!.items).toEqual(
					expect.arrayContaining([expect.objectContaining({ label: parentItemLabel })]),
				);
			});
		});

		it("should return organisational unit subtype for entity type", async () => {
			await withTransaction(async (db) => {
				const client = createTestClient(db);

				const { menuName, label, slug } = await seedWithWorkingGroupEntity(db);

				const response = await client.navigation.$get({ query: { menu: menuName } });

				expect(response.status).toBe(200);

				const data = await response.json();

				expect(data[0]!.items).toEqual(
					expect.arrayContaining([
						expect.objectContaining({
							kind: "link",
							label,
							href: `/network/working-groups/${slug}`,
							entity: {
								id: expect.any(String) as string,
								type: "working_group",
								slug,
								href: `/network/working-groups/${slug}`,
							},
						}),
					]),
				);
			});
		});

		it("should drop the href of an item that opens a dropdown", async () => {
			await withTransaction(async (db) => {
				const client = createTestClient(db);

				const { menuName, parentItemId, parentItemLabel, childItemHref } = await seed(db);

				// The cms no longer allows this, but rows predating that rule may still carry an href on
				// an item with children.
				await db
					.update(schema.navigationItems)
					.set({ href: f.internet.url() })
					.where(eq(schema.navigationItems.id, parentItemId));

				const response = await client.navigation.$get({ query: { menu: menuName } });

				const data = await response.json();

				expect(data[0]!.items).toEqual([
					{
						id: parentItemId,
						label: parentItemLabel,
						position: 0,
						kind: "submenu",
						children: [expect.objectContaining({ kind: "link", href: childItemHref }) as unknown],
					},
				]);
			});
		});

		it("should not return items nested more than one level deep", async () => {
			await withTransaction(async (db) => {
				const client = createTestClient(db);

				const { menuId, menuName, childItemId } = await seed(db);

				// Unique, so it cannot occur elsewhere in the response (a lorem word like "sit" can).
				const grandchildLabel = `grandchild-${uuidv7()}`;

				await db.insert(schema.navigationItems).values({
					id: uuidv7(),
					menuId,
					parentId: childItemId,
					label: grandchildLabel,
					href: f.internet.url(),
					position: 0,
				});

				const response = await client.navigation.$get({ query: { menu: menuName } });

				const data = await response.json();

				expect(JSON.stringify(data)).not.toContain(grandchildLabel);
			});
		});

		it("should omit an item that neither links anywhere nor holds children", async () => {
			await withTransaction(async (db) => {
				const client = createTestClient(db);

				const menuId = uuidv7();
				const menuName = f.word.noun();

				await db.insert(schema.navigationMenus).values({ id: menuId, name: menuName });

				await db.insert(schema.navigationItems).values({
					id: uuidv7(),
					menuId,
					parentId: null,
					label: f.lorem.word(),
					href: null,
					position: 0,
				});

				const response = await client.navigation.$get({ query: { menu: menuName } });

				expect(response.status).toBe(200);

				const data = await response.json();

				expect(data[0]!.items).toEqual([]);
			});
		});

		it("should return empty array for non-existing menu name", async () => {
			await withTransaction(async (db) => {
				const client = createTestClient(db);

				const response = await client.navigation.$get({ query: { menu: "non-existing-menu" } });

				expect(response.status).toBe(200);

				const data = await response.json();

				expect(data).toHaveLength(0);
			});
		});
	});
});
