/* eslint-disable @typescript-eslint/explicit-module-boundary-types */

import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";

import { imageAssetWidth, imageGridOptions } from "@/config/assets.config";
import { relationOptionsPageSize } from "@/lib/constants/relations";
import {
	getEntityContentBlocks,
	getResolvedEntityContentBlocks,
} from "@/lib/content-blocks-service";
import {
	type DetailsParams,
	getDetailsVersionForAdmin,
	getEditVersionForAdmin,
} from "@/lib/data/admin-document-versions";
import { assertAdminUser } from "@/lib/data/assert-admin-user";
import { publishedEntityVersionWhere } from "@/lib/data/current-entity-version";
import { getSelectedRelations } from "@/lib/data/relations";
import {
	selectedImageColumns,
	selectedImageWith,
	toSelectedImage,
} from "@/lib/data/selected-image";
import { db } from "@/lib/db";
import { matchesAllTerms } from "@/lib/db/search";
import { and, count, desc, eq, inArray, sql } from "@/lib/db/sql";
import { getEntityTypeLabel } from "@/lib/entity-type-label";
import { images } from "@/lib/images";

export type EventsSort = "duration" | "title";

interface GetEventsParams {
	/** @default 10 */
	limit?: number;
	/** @default 0 */
	offset?: number;
	q?: string;
	sort?: EventsSort;
	dir?: "asc" | "desc";
}

export async function getEventsForAdmin(currentUser: Pick<User, "role">, params: GetEventsParams) {
	assertAdminUser(currentUser);

	const { limit = 10, offset = 0, q, sort = "duration", dir = "desc" } = params;
	const query = q?.trim();
	const where = matchesAllTerms(query, schema.events.title);
	// Ties on the sorted column are broken by name, then id: without a total order postgres is
	// free to return tied rows differently per query, so a row can appear on two paginated pages
	// -- or on none.
	const orderBy = [
		sort === "title"
			? dir === "asc"
				? schema.events.title
				: desc(schema.events.title)
			: dir === "asc"
				? sql<Date>`lower(${schema.events.duration})`
				: desc(sql<Date>`lower(${schema.events.duration})`),
		schema.events.title,
		schema.events.id,
	];

	const pickedVersion = sql`COALESCE(${schema.documentLifecycle.draftId}, ${schema.documentLifecycle.publishedId})`;

	const [items, aggregate] = await Promise.all([
		db
			.select({
				duration: schema.events.duration,
				isFullDay: schema.events.isFullDay,
				id: schema.events.id,
				documentId: schema.entities.id,
				location: schema.events.location,
				slug: schema.entities.slug,
				summary: schema.events.summary,
				title: schema.events.title,
				website: schema.events.website,
				isPublished: sql<boolean>`${schema.documentLifecycle.publishedId} IS NOT NULL`,
				hasDraft: schema.documentLifecycle.hasDraftChanges,
				status: schema.entityStatus.type,
			})
			.from(schema.events)
			.innerJoin(schema.entityVersions, eq(schema.events.id, schema.entityVersions.id))
			.innerJoin(schema.entities, eq(schema.entityVersions.entityId, schema.entities.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entities.id),
			)
			.where(and(sql`${schema.entityVersions.id} = ${pickedVersion}`, where))
			.orderBy(...orderBy)
			.limit(limit)
			.offset(offset),
		db
			.select({ total: count() })
			.from(schema.events)
			.innerJoin(schema.entityVersions, eq(schema.events.id, schema.entityVersions.id))
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entityVersions.entityId),
			)
			.where(and(sql`${schema.entityVersions.id} = ${pickedVersion}`, where)),
	]);

	const total = aggregate.at(0)?.total ?? 0;

	const data = items.map((item) => {
		return {
			duration: item.duration,
			isFullDay: item.isFullDay,
			id: item.id,
			documentId: item.documentId,
			location: item.location,
			entity: { slug: item.slug },
			hasDraft: item.hasDraft,
			summary: item.summary,
			title: item.title,
			isPublished: item.isPublished,
			website: item.website,
		};
	});

	return { data, limit, offset, total };
}

interface GetEventByIdParams {
	id: schema.Event["id"];
}

export async function getEventById(params: GetEventByIdParams) {
	const { id } = params;

	const item = await db.query.events.findFirst({
		where: {
			id,
		},
		with: {
			entityVersion: {
				columns: {},
				with: {
					entity: {
						columns: {
							slug: true,
						},
					},
				},
			},
			image: {
				columns: {
					key: true,
				},
			},
		},
	});

	if (item == null) {
		return null;
	}

	const image = images.generateSignedImageUrl({
		key: item.image.key,
		options: { width: imageAssetWidth.featured },
	});

	const { entityVersion, ...rest } = item;
	const data = { ...rest, entity: entityVersion.entity, image };

	return data;
}

export interface EventOption {
	description: string;
	id: string;
	name: string;
}

interface GetEventOptionsParams {
	limit?: number;
	offset?: number;
	q?: string;
}

export async function getEventOptions(
	params: GetEventOptionsParams = {},
): Promise<{ items: Array<EventOption>; total: number }> {
	const { limit = relationOptionsPageSize, offset = 0, q } = params;
	const query = q?.trim();
	const searchWhere = matchesAllTerms(query, schema.events.title);
	const where = and(publishedEntityVersionWhere(), searchWhere);

	const [rows, aggregate] = await Promise.all([
		db
			.select({ id: schema.events.id, name: schema.events.title })
			.from(schema.events)
			.innerJoin(schema.entityVersions, eq(schema.events.id, schema.entityVersions.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
			.where(where)
			.orderBy(desc(sql<Date>`lower(${schema.events.duration})`), schema.events.id)
			.limit(limit)
			.offset(offset),
		db
			.select({ total: count() })
			.from(schema.events)
			.innerJoin(schema.entityVersions, eq(schema.events.id, schema.entityVersions.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
			.where(where),
	]);

	const description = getEntityTypeLabel({ entityType: "events" });
	const items = rows.map((item) => {
		return { ...item, description };
	});

	return { items, total: aggregate.at(0)?.total ?? 0 };
}

export async function getEventOptionsByIds(ids: ReadonlyArray<string>) {
	if (ids.length === 0) {
		return [];
	}

	const rows = await db
		.select({ id: schema.events.id, name: schema.events.title })
		.from(schema.events)
		.innerJoin(schema.entityVersions, eq(schema.events.id, schema.entityVersions.id))
		.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
		.where(and(publishedEntityVersionWhere(), inArray(schema.events.id, [...ids])))
		.orderBy(schema.events.title);

	const itemById = new Map(rows.map((row) => [row.id, row] as const));
	const description = getEntityTypeLabel({ entityType: "events" });

	return ids.flatMap((id) => {
		const item = itemById.get(id);
		return item != null ? [{ ...item, description }] : [];
	});
}

async function getEventVersion(versionId: string) {
	const event = await db.query.events.findFirst({
		where: { id: versionId },
		columns: {
			id: true,
			imageCaption: true,
			imageCaptionMode: true,
			duration: true,
			isFullDay: true,
			location: true,
			title: true,
			summary: true,
			website: true,
		},
		with: {
			entityVersion: {
				columns: { id: true },
				with: {
					entity: { columns: { id: true, slug: true } },
					status: { columns: { id: true, type: true } },
				},
			},
			image: { columns: selectedImageColumns, with: selectedImageWith },
		},
	});

	if (event == null) {
		return null;
	}

	return { ...event, image: toSelectedImage(event.image, imageGridOptions) };
}

export async function getEventDetailsForAdmin(
	currentUser: Pick<User, "role">,
	params: DetailsParams,
) {
	const version = await getDetailsVersionForAdmin(currentUser, { entityType: "events", ...params });

	if (version == null) {
		return null;
	}

	const [event, contentBlocks, relations] = await Promise.all([
		getEventVersion(version.versionId),
		getResolvedEntityContentBlocks(version.versionId, "content"),
		getSelectedRelations(version.documentId),
	]);

	if (event == null) {
		return null;
	}

	return { ...version, ...relations, contentBlocks, event };
}

/** Creates the draft to edit when the document has none yet. */
export async function getEventEditDataForAdmin(currentUser: Pick<User, "role">, slug: string) {
	const version = await getEditVersionForAdmin(currentUser, { entityType: "events", slug });

	if (version == null) {
		return null;
	}

	const [event, contentBlocks, relations] = await Promise.all([
		getEventVersion(version.versionId),
		getEntityContentBlocks(version.versionId, "content"),
		getSelectedRelations(version.documentId),
	]);

	if (event == null) {
		return null;
	}

	return { ...version, ...relations, contentBlocks, event };
}

export type EventsWithEntities = Awaited<ReturnType<typeof getEventsForAdmin>>;
export type EventWithEntities = Awaited<ReturnType<typeof getEventById>>;
