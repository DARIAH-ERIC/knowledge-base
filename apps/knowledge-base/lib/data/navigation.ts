/* eslint-disable @typescript-eslint/explicit-module-boundary-types */

import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";

import type { EntityOption } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/navigation/_components/navigation-item-form-dialog";
import { assertAdminUser } from "@/lib/data/assert-admin-user";
import { publishedEntityVersionWhere } from "@/lib/data/current-entity-version";
import { db } from "@/lib/db";
import { eq } from "@/lib/db/sql";

/** The navigation menus with their items, and the published entities an item can link to. */
export async function getNavigationForAdmin(currentUser: Pick<User, "role">) {
	assertAdminUser(currentUser);

	const [menus, pages, spotlightArticles, impactCaseStudies] = await Promise.all([
		db.query.navigationMenus.findMany({
			orderBy: { name: "asc" },
			with: {
				// Items can share a position: keep the order in which they were created then.
				items: { orderBy: { position: "asc", id: "asc" } },
			},
		}),
		db
			.select({ id: schema.entityVersions.entityId, title: schema.pages.title })
			.from(schema.pages)
			.innerJoin(schema.entityVersions, eq(schema.pages.id, schema.entityVersions.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
			.where(publishedEntityVersionWhere())
			.orderBy(schema.pages.title),
		db
			.select({ id: schema.entityVersions.entityId, title: schema.spotlightArticles.title })
			.from(schema.spotlightArticles)
			.innerJoin(schema.entityVersions, eq(schema.spotlightArticles.id, schema.entityVersions.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
			.where(publishedEntityVersionWhere())
			.orderBy(schema.spotlightArticles.title),
		db
			.select({ id: schema.entityVersions.entityId, title: schema.impactCaseStudies.title })
			.from(schema.impactCaseStudies)
			.innerJoin(schema.entityVersions, eq(schema.impactCaseStudies.id, schema.entityVersions.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
			.where(publishedEntityVersionWhere())
			.orderBy(schema.impactCaseStudies.title),
	]);

	const entityTitleMap = new Map<string, { title: string; type: EntityOption["type"] }>([
		...pages.map((e): [string, { title: string; type: EntityOption["type"] }] => [
			e.id,
			{ title: e.title, type: "page" },
		]),
		...spotlightArticles.map((e): [string, { title: string; type: EntityOption["type"] }] => [
			e.id,
			{ title: e.title, type: "spotlight" },
		]),
		...impactCaseStudies.map((e): [string, { title: string; type: EntityOption["type"] }] => [
			e.id,
			{ title: e.title, type: "impact-case-study" },
		]),
	]);

	const menusWithItems = menus.map((menu) => {
		return {
			id: menu.id,
			name: menu.name,
			items: menu.items.map((item) => {
				const entityMeta = item.entityId != null ? entityTitleMap.get(item.entityId) : null;
				return {
					id: item.id,
					menuId: item.menuId,
					parentId: item.parentId,
					label: item.label,
					href: item.href,
					entityId: item.entityId,
					isExternal: item.isExternal,
					position: item.position,
					entityTitle: entityMeta?.title ?? null,
				};
			}),
		};
	});

	const entities: Array<EntityOption> = [
		...pages.map((e) => {
			return { id: e.id, title: e.title, type: "page" as const };
		}),
		...spotlightArticles.map((e) => {
			return { id: e.id, title: e.title, type: "spotlight" as const };
		}),
		...impactCaseStudies.map((e) => {
			return { id: e.id, title: e.title, type: "impact-case-study" as const };
		}),
	];

	return { entities, menus: menusWithItems };
}
