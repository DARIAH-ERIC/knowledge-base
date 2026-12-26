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

export type FundingCallsSort = "duration" | "title";

interface GetFundingCallsParams {
	/** @default 10 */
	limit?: number;
	/** @default 0 */
	offset?: number;
	q?: string;
	sort?: FundingCallsSort;
	dir?: "asc" | "desc";
}

export async function getFundingCallsForAdmin(
	currentUser: Pick<User, "role">,
	params: GetFundingCallsParams,
) {
	assertAdminUser(currentUser);

	const { limit = 10, offset = 0, q, sort = "duration", dir = "desc" } = params;
	const query = q?.trim();
	const where =
		query != null && query !== "" ? matchesAllTerms(query, schema.fundingCalls.title) : undefined;
	// Ties on the sorted column are broken by name, then id: without a total order postgres is
	// free to return tied rows differently per query, so a row can appear on two paginated pages
	// -- or on none.
	const orderBy = [
		sort === "title"
			? dir === "asc"
				? schema.fundingCalls.title
				: desc(schema.fundingCalls.title)
			: dir === "asc"
				? sql<Date>`lower(${schema.fundingCalls.duration})`
				: desc(sql<Date>`lower(${schema.fundingCalls.duration})`),
		schema.fundingCalls.title,
		schema.fundingCalls.id,
	];

	const pickedVersion = sql`COALESCE(${schema.documentLifecycle.draftId}, ${schema.documentLifecycle.publishedId})`;

	const [items, aggregate] = await Promise.all([
		db
			.select({
				documentId: schema.entities.id,
				duration: schema.fundingCalls.duration,
				id: schema.fundingCalls.id,
				slug: schema.entities.slug,
				summary: schema.fundingCalls.summary,
				title: schema.fundingCalls.title,
				isPublished: sql<boolean>`${schema.documentLifecycle.publishedId} IS NOT NULL`,
				hasDraft: schema.documentLifecycle.hasDraftChanges,
				status: schema.entityStatus.type,
			})
			.from(schema.fundingCalls)
			.innerJoin(schema.entityVersions, eq(schema.fundingCalls.id, schema.entityVersions.id))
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
			.from(schema.fundingCalls)
			.innerJoin(schema.entityVersions, eq(schema.fundingCalls.id, schema.entityVersions.id))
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
			entity: { slug: item.slug },
			hasDraft: item.hasDraft,
			summary: item.summary,
			title: item.title,
			isPublished: item.isPublished,
			status: item.status,
		};
	});

	return { data, limit, offset, total };
}

interface GetFundingCallByIdParams {
	id: schema.FundingCall["id"];
}

export async function getFundingCallById(params: GetFundingCallByIdParams) {
	const { id } = params;

	const item = await db.query.fundingCalls.findFirst({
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

async function getFundingCallVersion(versionId: string) {
	const fundingCall = await db.query.fundingCalls.findFirst({
		where: { id: versionId },
		columns: {
			id: true,
			imageCaption: true,
			imageCaptionMode: true,
			showTableOfContents: true,
			duration: true,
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

	if (fundingCall == null) {
		return null;
	}

	return { ...fundingCall, image: toSelectedImage(fundingCall.image, imageGridOptions) };
}

export async function getFundingCallDetailsForAdmin(
	currentUser: Pick<User, "role">,
	params: DetailsParams,
) {
	const version = await getDetailsVersionForAdmin(currentUser, {
		entityType: "funding_calls",
		...params,
	});

	if (version == null) {
		return null;
	}

	const [fundingCall, contentBlocks, relations] = await Promise.all([
		getFundingCallVersion(version.versionId),
		getResolvedEntityContentBlocks(version.versionId, "content"),
		getSelectedRelations(version.documentId),
	]);

	if (fundingCall == null) {
		return null;
	}

	return { ...version, ...relations, contentBlocks, fundingCall };
}

/** Creates the draft to edit when the document has none yet. */
export async function getFundingCallEditDataForAdmin(
	currentUser: Pick<User, "role">,
	slug: string,
) {
	const version = await getEditVersionForAdmin(currentUser, { entityType: "funding_calls", slug });

	if (version == null) {
		return null;
	}

	const [fundingCall, contentBlocks, relations] = await Promise.all([
		getFundingCallVersion(version.versionId),
		getEntityContentBlocks(version.versionId, "content"),
		getSelectedRelations(version.documentId),
	]);

	if (fundingCall == null) {
		return null;
	}

	return { ...version, ...relations, contentBlocks, fundingCall };
}

export type FundingCallsWithEntities = Awaited<ReturnType<typeof getFundingCallsForAdmin>>;
export type FundingCallWithEntities = Awaited<ReturnType<typeof getFundingCallById>>;
