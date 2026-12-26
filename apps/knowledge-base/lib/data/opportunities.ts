/* eslint-disable @typescript-eslint/explicit-module-boundary-types */

import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";

import { imageGridOptions } from "@/config/assets.config";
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
import { getSelectedRelations } from "@/lib/data/relations";
import {
	selectedImageColumns,
	selectedImageWith,
	toSelectedImage,
} from "@/lib/data/selected-image";
import { db } from "@/lib/db";
import { matchesAllTerms } from "@/lib/db/search";
import { and, count, desc, eq, sql } from "@/lib/db/sql";

export type OpportunitiesSort = "duration" | "source" | "title";

interface GetOpportunitiesParams {
	/** @default 10 */
	limit?: number;
	/** @default 0 */
	offset?: number;
	q?: string;
	sort?: OpportunitiesSort;
	dir?: "asc" | "desc";
}

export async function getOpportunitiesForAdmin(
	currentUser: Pick<User, "role">,
	params: GetOpportunitiesParams,
) {
	assertAdminUser(currentUser);

	const { limit = 10, offset = 0, q, sort = "duration", dir = "desc" } = params;
	const query = q?.trim();
	const where =
		query != null && query !== "" ? matchesAllTerms(query, schema.opportunities.title) : undefined;
	// Ties on the sorted column are broken by name, then id: without a total order postgres is
	// free to return tied rows differently per query, so a row can appear on two paginated pages
	// -- or on none.
	const orderBy = [
		sort === "title"
			? dir === "asc"
				? schema.opportunities.title
				: desc(schema.opportunities.title)
			: sort === "source"
				? dir === "asc"
					? schema.opportunitySources.source
					: desc(schema.opportunitySources.source)
				: dir === "asc"
					? sql<Date>`lower(${schema.opportunities.duration})`
					: desc(sql<Date>`lower(${schema.opportunities.duration})`),
		schema.opportunities.title,
		schema.opportunities.id,
	];

	const pickedVersion = sql`COALESCE(${schema.documentLifecycle.draftId}, ${schema.documentLifecycle.publishedId})`;

	const [items, aggregate] = await Promise.all([
		db
			.select({
				documentId: schema.entities.id,
				duration: schema.opportunities.duration,
				id: schema.opportunities.id,
				source: schema.opportunitySources.source,
				sourceId: schema.opportunities.sourceId,
				slug: schema.entities.slug,
				summary: schema.opportunities.summary,
				title: schema.opportunities.title,
				website: schema.opportunities.website,
				isPublished: sql<boolean>`${schema.documentLifecycle.publishedId} IS NOT NULL`,
				hasDraft: schema.documentLifecycle.hasDraftChanges,
				status: schema.entityStatus.type,
			})
			.from(schema.opportunities)
			.innerJoin(schema.entityVersions, eq(schema.opportunities.id, schema.entityVersions.id))
			.innerJoin(schema.entities, eq(schema.entityVersions.entityId, schema.entities.id))
			.innerJoin(
				schema.opportunitySources,
				eq(schema.opportunities.sourceId, schema.opportunitySources.id),
			)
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
			.from(schema.opportunities)
			.innerJoin(schema.entityVersions, eq(schema.opportunities.id, schema.entityVersions.id))
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entityVersions.entityId),
			)
			.where(and(sql`${schema.entityVersions.id} = ${pickedVersion}`, where)),
	]);

	const total = aggregate.at(0)?.total ?? 0;

	const data = items.map((item) => {
		return {
			documentId: item.documentId,
			duration: item.duration,
			id: item.id,
			sourceId: item.sourceId,
			source: {
				id: item.sourceId,
				source: item.source,
			},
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

interface GetOpportunityByIdParams {
	id: schema.Opportunity["id"];
}

export async function getOpportunityById(params: GetOpportunityByIdParams) {
	const { id } = params;

	const item = await db.query.opportunities.findFirst({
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
		},
	});

	if (item == null) {
		return null;
	}

	const { entityVersion, ...rest } = item;
	const data = { ...rest, entity: entityVersion.entity };

	return data;
}

async function getOpportunityVersion(versionId: string) {
	const opportunity = await db.query.opportunities.findFirst({
		where: { id: versionId },
		columns: {
			id: true,
			imageCaption: true,
			imageCaptionMode: true,
			showTableOfContents: true,
			duration: true,
			sourceId: true,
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
			source: { columns: { id: true, source: true } },
		},
	});

	if (opportunity == null) {
		return null;
	}

	return {
		...opportunity,
		image: opportunity.image != null ? toSelectedImage(opportunity.image, imageGridOptions) : null,
	};
}

export async function getOpportunityDetailsForAdmin(
	currentUser: Pick<User, "role">,
	params: DetailsParams,
) {
	const version = await getDetailsVersionForAdmin(currentUser, {
		entityType: "opportunities",
		...params,
	});

	if (version == null) {
		return null;
	}

	const [opportunity, contentBlocks, relations] = await Promise.all([
		getOpportunityVersion(version.versionId),
		getResolvedEntityContentBlocks(version.versionId, "content"),
		getSelectedRelations(version.documentId),
	]);

	if (opportunity == null) {
		return null;
	}

	return { ...version, ...relations, contentBlocks, opportunity };
}

/** Creates the draft to edit when the document has none yet. */
export async function getOpportunityEditDataForAdmin(
	currentUser: Pick<User, "role">,
	slug: string,
) {
	const version = await getEditVersionForAdmin(currentUser, { entityType: "opportunities", slug });

	if (version == null) {
		return null;
	}

	const [opportunity, contentBlocks, relations] = await Promise.all([
		getOpportunityVersion(version.versionId),
		getEntityContentBlocks(version.versionId, "content"),
		getSelectedRelations(version.documentId),
	]);

	if (opportunity == null) {
		return null;
	}

	return { ...version, ...relations, contentBlocks, opportunity };
}

export async function getOpportunitySourcesForAdmin(currentUser: Pick<User, "role">) {
	assertAdminUser(currentUser);

	return db.query.opportunitySources.findMany({
		orderBy: { source: "asc" },
		columns: { id: true, source: true },
	});
}

export type OpportunitiesWithEntities = Awaited<ReturnType<typeof getOpportunitiesForAdmin>>;
export type OpportunityWithEntities = Awaited<ReturnType<typeof getOpportunityById>>;
