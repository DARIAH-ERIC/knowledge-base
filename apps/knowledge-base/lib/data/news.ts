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
import { type Database, type Transaction, db } from "@/lib/db";
import { matchesAllTerms } from "@/lib/db/search";
import { and, count, desc, eq, inArray, sql } from "@/lib/db/sql";
import { images } from "@/lib/images/";

export type NewsSort = "publicationDate" | "title";

interface GetNewsParams {
	/** @default 10 */
	limit?: number;
	/** @default 0 */
	offset?: number;
	q?: string;
	sort?: NewsSort;
	dir?: "asc" | "desc";
}

export async function getNewsForAdmin(
	currentUser: Pick<User, "role">,
	params: GetNewsParams,
	queryDb: Database | Transaction = db,
) {
	assertAdminUser(currentUser);

	const { limit = 10, offset = 0, q, sort = "publicationDate", dir = "desc" } = params;
	const query = q?.trim();
	const where = matchesAllTerms(query, schema.news.title);
	// Ties on the sorted column are broken by name, then id: without a total order postgres is
	// free to return tied rows differently per query, so a row can appear on two paginated pages
	// -- or on none.
	const orderBy = [
		sort === "title"
			? dir === "asc"
				? schema.news.title
				: desc(schema.news.title)
			: dir === "asc"
				? schema.news.publicationDate
				: desc(schema.news.publicationDate),
		schema.news.title,
		schema.news.id,
	];

	// Pick the draft version when one exists, otherwise the published version — one row per
	// document. The document_lifecycle view already collapses the two-version-per-document shape
	// into a single row, so we join it once instead of running correlated subqueries per row.
	const pickedVersion = sql`COALESCE(${schema.documentLifecycle.draftId}, ${schema.documentLifecycle.publishedId})`;

	const [items, aggregate] = await Promise.all([
		queryDb
			.select({
				id: schema.news.id,
				documentId: schema.entities.id,
				slug: schema.entities.slug,
				summary: schema.news.summary,
				title: schema.news.title,
				publicationDate: schema.news.publicationDate,
				isPublished: sql<boolean>`${schema.documentLifecycle.publishedId} IS NOT NULL`,
				hasDraft: schema.documentLifecycle.hasDraftChanges,
				status: schema.entityStatus.type,
				updatedAt: schema.entityVersions.updatedAt,
			})
			.from(schema.news)
			.innerJoin(schema.entityVersions, eq(schema.news.id, schema.entityVersions.id))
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
		queryDb
			.select({ total: count() })
			.from(schema.news)
			.innerJoin(schema.entityVersions, eq(schema.news.id, schema.entityVersions.id))
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entityVersions.entityId),
			)
			.where(and(sql`${schema.entityVersions.id} = ${pickedVersion}`, where)),
	]);

	const total = aggregate.at(0)?.total ?? 0;

	const data = items.map((item) => {
		return {
			id: item.id,
			documentId: item.documentId,
			entity: { slug: item.slug },
			hasDraft: item.hasDraft,
			summary: item.summary,
			title: item.title,
			isPublished: item.isPublished,
			publicationDate: item.publicationDate,
			status: item.status,
			updatedAt: item.updatedAt,
		};
	});

	return { data, limit, offset, total };
}

interface GetNewsItemByIdParams {
	id: schema.NewsItem["id"];
}

export async function getNewsItemById(params: GetNewsItemByIdParams) {
	const { id } = params;

	const item = await db.query.news.findFirst({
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

export interface NewsItemOption {
	id: string;
	name: string;
}

interface GetNewsItemOptionsParams {
	limit?: number;
	offset?: number;
	q?: string;
}

export async function getNewsItemOptions(
	params: GetNewsItemOptionsParams = {},
): Promise<{ items: Array<NewsItemOption>; total: number }> {
	const { limit = relationOptionsPageSize, offset = 0, q } = params;
	const query = q?.trim();
	const searchWhere = matchesAllTerms(query, schema.news.title);
	const where = and(publishedEntityVersionWhere(), searchWhere);

	const [items, aggregate] = await Promise.all([
		db
			.select({ id: schema.news.id, name: schema.news.title })
			.from(schema.news)
			.innerJoin(schema.entityVersions, eq(schema.news.id, schema.entityVersions.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
			.where(where)
			.orderBy(desc(schema.news.publicationDate), schema.news.id)
			.limit(limit)
			.offset(offset),
		db
			.select({ total: count() })
			.from(schema.news)
			.innerJoin(schema.entityVersions, eq(schema.news.id, schema.entityVersions.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
			.where(where),
	]);

	return { items, total: aggregate.at(0)?.total ?? 0 };
}

export async function getNewsItemOptionsByIds(ids: ReadonlyArray<string>) {
	if (ids.length === 0) {
		return [];
	}

	const rows = await db
		.select({ id: schema.news.id, name: schema.news.title })
		.from(schema.news)
		.innerJoin(schema.entityVersions, eq(schema.news.id, schema.entityVersions.id))
		.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
		.where(and(publishedEntityVersionWhere(), inArray(schema.news.id, [...ids])))
		.orderBy(schema.news.title);

	const itemById = new Map(rows.map((row) => [row.id, row] as const));

	return ids.flatMap((id) => {
		const item = itemById.get(id);
		return item != null ? [item] : [];
	});
}

async function getNewsItemVersion(versionId: string) {
	const newsItem = await db.query.news.findFirst({
		where: { id: versionId },
		columns: {
			id: true,
			imageCaption: true,
			imageCaptionMode: true,
			publicationDate: true,
			title: true,
			summary: true,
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

	if (newsItem == null) {
		return null;
	}

	return { ...newsItem, image: toSelectedImage(newsItem.image, imageGridOptions) };
}

export async function getNewsItemDetailsForAdmin(
	currentUser: Pick<User, "role">,
	params: DetailsParams,
) {
	const version = await getDetailsVersionForAdmin(currentUser, { entityType: "news", ...params });

	if (version == null) {
		return null;
	}

	const [newsItem, contentBlocks, relations] = await Promise.all([
		getNewsItemVersion(version.versionId),
		getResolvedEntityContentBlocks(version.versionId, "content"),
		getSelectedRelations(version.documentId),
	]);

	if (newsItem == null) {
		return null;
	}

	return { ...version, ...relations, contentBlocks, newsItem };
}

/** Creates the draft to edit when the document has none yet. */
export async function getNewsItemEditDataForAdmin(currentUser: Pick<User, "role">, slug: string) {
	const version = await getEditVersionForAdmin(currentUser, { entityType: "news", slug });

	if (version == null) {
		return null;
	}

	const [newsItem, contentBlocks, relations] = await Promise.all([
		getNewsItemVersion(version.versionId),
		getEntityContentBlocks(version.versionId, "content"),
		getSelectedRelations(version.documentId),
	]);

	if (newsItem == null) {
		return null;
	}

	return { ...version, ...relations, contentBlocks, newsItem };
}

export type NewsWithEntities = Awaited<ReturnType<typeof getNewsForAdmin>>;
export type NewsItemWithEntities = Awaited<ReturnType<typeof getNewsItemById>>;
