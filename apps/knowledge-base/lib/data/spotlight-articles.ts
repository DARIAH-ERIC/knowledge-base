/* eslint-disable @typescript-eslint/explicit-module-boundary-types */

import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";

import { imageAssetWidth, imageGridOptions } from "@/config/assets.config";
import {
	getEntityContentBlocks,
	getResolvedEntityContentBlocks,
} from "@/lib/content-blocks-service";
import {
	type DetailsParams,
	getDetailsVersionForAdmin,
	getEditVersionForAdmin,
} from "@/lib/data/admin-document-versions";
import { getSpotlightArticleContributors } from "@/lib/data/article-contributors";
import { assertAdminUser } from "@/lib/data/assert-admin-user";
import { getSelectedRelations } from "@/lib/data/relations";
import {
	selectedImageColumns,
	selectedImageWith,
	toSelectedImage,
} from "@/lib/data/selected-image";
import { db } from "@/lib/db";
import { matchesAllTerms } from "@/lib/db/search";
import { and, count, desc, eq, sql } from "@/lib/db/sql";
import { images } from "@/lib/images";

export type SpotlightArticlesSort = "publicationDate" | "title";

interface GetSpotlightArticlesParams {
	/** @default 10 */
	limit?: number;
	/** @default 0 */
	offset?: number;
	q?: string;
	sort?: SpotlightArticlesSort;
	dir?: "asc" | "desc";
}

export async function getSpotlightArticlesForAdmin(
	currentUser: Pick<User, "role">,
	params: GetSpotlightArticlesParams,
) {
	assertAdminUser(currentUser);

	const { limit = 10, offset = 0, q, sort = "publicationDate", dir = "desc" } = params;
	const query = q?.trim();
	const where =
		query != null && query !== ""
			? matchesAllTerms(query, schema.spotlightArticles.title)
			: undefined;
	// Ties on the sorted column are broken by name, then id: without a total order postgres is
	// free to return tied rows differently per query, so a row can appear on two paginated pages
	// -- or on none.
	const orderBy = [
		sort === "title"
			? dir === "asc"
				? schema.spotlightArticles.title
				: desc(schema.spotlightArticles.title)
			: dir === "asc"
				? schema.spotlightArticles.publicationDate
				: desc(schema.spotlightArticles.publicationDate),
		schema.spotlightArticles.title,
		schema.spotlightArticles.id,
	];

	const pickedVersion = sql`COALESCE(${schema.documentLifecycle.draftId}, ${schema.documentLifecycle.publishedId})`;

	const [items, aggregate] = await Promise.all([
		db
			.select({
				id: schema.spotlightArticles.id,
				documentId: schema.entities.id,
				slug: schema.entities.slug,
				summary: schema.spotlightArticles.summary,
				title: schema.spotlightArticles.title,
				publicationDate: schema.spotlightArticles.publicationDate,
				isPublished: sql<boolean>`${schema.documentLifecycle.publishedId} IS NOT NULL`,
				hasDraft: schema.documentLifecycle.hasDraftChanges,
				status: schema.entityStatus.type,
				updatedAt: schema.entityVersions.updatedAt,
			})
			.from(schema.spotlightArticles)
			.innerJoin(schema.entityVersions, eq(schema.spotlightArticles.id, schema.entityVersions.id))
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
			.from(schema.spotlightArticles)
			.innerJoin(schema.entityVersions, eq(schema.spotlightArticles.id, schema.entityVersions.id))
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

interface GetSpotlightArticleByIdParams {
	id: schema.SpotlightArticle["id"];
}

export async function getSpotlightArticleById(params: GetSpotlightArticleByIdParams) {
	const { id } = params;

	const item = await db.query.spotlightArticles.findFirst({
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

async function getSpotlightArticleVersion(versionId: string) {
	const spotlightArticle = await db.query.spotlightArticles.findFirst({
		where: { id: versionId },
		columns: {
			id: true,
			imageCaption: true,
			imageCaptionMode: true,
			showTableOfContents: true,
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

	if (spotlightArticle == null) {
		return null;
	}

	return { ...spotlightArticle, image: toSelectedImage(spotlightArticle.image, imageGridOptions) };
}

export async function getSpotlightArticleDetailsForAdmin(
	currentUser: Pick<User, "role">,
	params: DetailsParams,
) {
	const version = await getDetailsVersionForAdmin(currentUser, {
		entityType: "spotlight_articles",
		...params,
	});

	if (version == null) {
		return null;
	}

	const [spotlightArticle, contentBlocks, relations, contributors] = await Promise.all([
		getSpotlightArticleVersion(version.versionId),
		getResolvedEntityContentBlocks(version.versionId, "content"),
		getSelectedRelations(version.documentId),
		getSpotlightArticleContributors(version.documentId),
	]);

	if (spotlightArticle == null) {
		return null;
	}

	return { ...version, ...relations, contentBlocks, contributors, spotlightArticle };
}

/** Creates the draft to edit when the document has none yet. */
export async function getSpotlightArticleEditDataForAdmin(
	currentUser: Pick<User, "role">,
	slug: string,
) {
	const version = await getEditVersionForAdmin(currentUser, {
		entityType: "spotlight_articles",
		slug,
	});

	if (version == null) {
		return null;
	}

	const [spotlightArticle, contentBlocks, relations, contributors] = await Promise.all([
		getSpotlightArticleVersion(version.versionId),
		getEntityContentBlocks(version.versionId, "content"),
		getSelectedRelations(version.documentId),
		getSpotlightArticleContributors(version.documentId),
	]);

	if (spotlightArticle == null) {
		return null;
	}

	return { ...version, ...relations, contentBlocks, contributors, spotlightArticle };
}

export type SpotlightArticlesWithEntities = Awaited<
	ReturnType<typeof getSpotlightArticlesForAdmin>
>;
export type SpotlightArticleWithEntities = Awaited<ReturnType<typeof getSpotlightArticleById>>;
