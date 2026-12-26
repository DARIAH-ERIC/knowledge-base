/* eslint-disable @typescript-eslint/explicit-module-boundary-types */

import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";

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
import { db } from "@/lib/db";
import { matchesAllTerms } from "@/lib/db/search";
import { and, count, desc, eq, sql } from "@/lib/db/sql";

export type DocumentationPagesSort = "title" | "updatedAt";

interface GetDocumentationPagesParams {
	limit?: number;
	offset?: number;
	q?: string;
	sort?: DocumentationPagesSort;
	dir?: "asc" | "desc";
}

export async function getDocumentationPagesForAdmin(
	currentUser: Pick<User, "role">,
	params: GetDocumentationPagesParams,
) {
	assertAdminUser(currentUser);

	const { limit = 10, offset = 0, q, sort = "updatedAt", dir = "desc" } = params;
	const query = q?.trim();
	const searchWhere = matchesAllTerms(query, schema.documentationPages.title);
	// Ties on the sorted column are broken by name, then id: without a total order postgres is
	// free to return tied rows differently per query, so a row can appear on two paginated pages
	// -- or on none.
	const orderBy = [
		sort === "title"
			? dir === "asc"
				? schema.documentationPages.title
				: desc(schema.documentationPages.title)
			: dir === "asc"
				? schema.entityVersions.updatedAt
				: desc(schema.entityVersions.updatedAt),
		schema.documentationPages.title,
		schema.documentationPages.id,
	];

	const pickedVersion = sql`COALESCE(${schema.documentLifecycle.draftId}, ${schema.documentLifecycle.publishedId})`;

	const [items, aggregate] = await Promise.all([
		db
			.select({
				// `id` is the picked *version* id (documentation_pages is keyed by entity_versions.id);
				// the document id is what mutations operate on.
				documentId: schema.entities.id,
				id: schema.documentationPages.id,
				slug: schema.entities.slug,
				hasDraft: schema.documentLifecycle.hasDraftChanges,
				isPublished: sql<boolean>`${schema.documentLifecycle.publishedId} IS NOT NULL`,
				title: schema.documentationPages.title,
				updatedAt: schema.entityVersions.updatedAt,
			})
			.from(schema.documentationPages)
			.innerJoin(schema.entityVersions, eq(schema.documentationPages.id, schema.entityVersions.id))
			.innerJoin(schema.entities, eq(schema.entityVersions.entityId, schema.entities.id))
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entities.id),
			)
			.where(and(sql`${schema.entityVersions.id} = ${pickedVersion}`, searchWhere))
			.orderBy(...orderBy)
			.limit(limit)
			.offset(offset),
		db
			.select({ total: count() })
			.from(schema.documentationPages)
			.innerJoin(schema.entityVersions, eq(schema.documentationPages.id, schema.entityVersions.id))
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entityVersions.entityId),
			)
			.where(and(sql`${schema.entityVersions.id} = ${pickedVersion}`, searchWhere)),
	]);

	return {
		data: items.map((item) => {
			return {
				documentId: item.documentId,
				id: item.id,
				entity: { slug: item.slug },
				hasDraft: item.hasDraft,
				isPublished: item.isPublished,
				title: item.title,
				updatedAt: item.updatedAt,
			};
		}),
		limit,
		offset,
		total: aggregate.at(0)?.total ?? 0,
	};
}

interface GetDocumentationPageByIdParams {
	id: schema.DocumentationPage["id"];
}

export async function getDocumentationPageById(params: GetDocumentationPageByIdParams) {
	const { id } = params;

	const item = await db.query.documentationPages.findFirst({
		where: {
			id,
		},
		with: {
			entityVersion: {
				columns: { id: true },
				with: {
					entity: {
						columns: {
							id: true,
							slug: true,
						},
					},
				},
			},
		},
	});

	if (item == null) {
		return null;
	}

	const { entityVersion, ...rest } = item;
	return { ...rest, entity: entityVersion.entity };
}

async function getDocumentationPageVersion(versionId: string) {
	return db.query.documentationPages.findFirst({
		where: { id: versionId },
		columns: {
			id: true,
			title: true,
		},
		with: {
			entityVersion: {
				columns: { id: true },
				with: {
					entity: { columns: { id: true, slug: true } },
					status: { columns: { id: true, type: true } },
				},
			},
		},
	});
}

export async function getDocumentationPageDetailsForAdmin(
	currentUser: Pick<User, "role">,
	params: DetailsParams,
) {
	const version = await getDetailsVersionForAdmin(currentUser, {
		entityType: "documentation_pages",
		...params,
	});

	if (version == null) {
		return null;
	}

	const [documentationPage, contentBlocks] = await Promise.all([
		getDocumentationPageVersion(version.versionId),
		getResolvedEntityContentBlocks(version.versionId, "content"),
	]);

	if (documentationPage == null) {
		return null;
	}

	return { ...version, contentBlocks, documentationPage };
}

/** Creates the draft to edit when the document has none yet. */
export async function getDocumentationPageEditDataForAdmin(
	currentUser: Pick<User, "role">,
	slug: string,
) {
	const version = await getEditVersionForAdmin(currentUser, {
		entityType: "documentation_pages",
		slug,
	});

	if (version == null) {
		return null;
	}

	const [documentationPage, contentBlocks] = await Promise.all([
		getDocumentationPageVersion(version.versionId),
		getEntityContentBlocks(version.versionId, "content"),
	]);

	if (documentationPage == null) {
		return null;
	}

	return { ...version, contentBlocks, documentationPage };
}
