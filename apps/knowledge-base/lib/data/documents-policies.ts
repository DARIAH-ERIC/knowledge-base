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
import { latestChangedEntityVersionWhere } from "@/lib/data/current-entity-version";
import {
	selectedImageColumns,
	selectedImageWith,
	toSelectedImage,
} from "@/lib/data/selected-image";
import { db } from "@/lib/db";
import { asc, count, eq, sql } from "@/lib/db/sql";
import { images } from "@/lib/images";

interface GetDocumentsPoliciesParams {
	/** @default 10 */
	limit?: number;
	/** @default 0 */
	offset?: number;
}

export async function getDocumentsPolicies(params: GetDocumentsPoliciesParams) {
	const { limit = 10, offset = 0 } = params;

	const [items, aggregate] = await Promise.all([
		db.query.documentsPolicies.findMany({
			with: {
				entityVersion: {
					columns: { id: true, updatedAt: true },
					with: {
						entity: {
							columns: {
								slug: true,
							},
						},
					},
				},
			},
			orderBy: { entityVersion: { updatedAt: "desc" } },
			limit,
			offset,
		}),
		db
			.select({ total: count() })
			.from(schema.documentsPolicies)
			.innerJoin(schema.entityVersions, eq(schema.documentsPolicies.id, schema.entityVersions.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id)),
	]);

	const total = aggregate.at(0)?.total ?? 0;

	const data = items.map(({ entityVersion, ...rest }) => {
		return {
			...rest,
			entity: { slug: entityVersion.entity.slug, updatedAt: entityVersion.updatedAt },
		};
	});

	return { data, limit, offset, total };
}

interface GetDocumentOrPolicyByIdParams {
	id: schema.DocumentOrPolicy["id"];
}

export async function getDocumentOrPolicyById(params: GetDocumentOrPolicyByIdParams) {
	const { id } = params;

	const item = await db.query.documentsPolicies.findFirst({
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
			document: {
				columns: selectedImageColumns,
				with: selectedImageWith,
			},
		},
	});

	if (item == null) {
		return null;
	}

	const { entityVersion, ...rest } = item;
	const data = {
		...rest,
		entity: entityVersion.entity,
		document: item.document != null ? toSelectedImage(item.document, imageGridOptions) : null,
	};

	return data;
}

/** Everything the documents and policies screen lists: the groups, their entries, and the aliases. */
export async function getDocumentsPoliciesOverviewForAdmin(currentUser: Pick<User, "role">) {
	assertAdminUser(currentUser);

	const [groups, documents, aliasRows] = await Promise.all([
		db.query.documentPolicyGroups.findMany({
			orderBy: { position: "asc" },
		}),
		db
			.select({
				id: schema.documentsPolicies.id,
				title: schema.documentsPolicies.title,
				summary: schema.documentsPolicies.summary,
				url: schema.documentsPolicies.url,
				linkUrl: schema.documentsPolicies.linkUrl,
				groupId: schema.documentsPolicies.groupId,
				position: schema.documentsPolicies.position,
				entityId: schema.entities.id,
				slug: schema.entities.slug,
				hasDraft: sql<boolean>`${schema.entityStatus.type} = 'draft'`,
				isPublished: sql<boolean>`${schema.documentLifecycle.publishedId} IS NOT NULL`,
				document: {
					id: schema.assets.id,
					key: schema.assets.key,
					label: schema.assets.label,
					alt: schema.assets.alt,
					caption: schema.assets.caption,
					licenseId: schema.assets.licenseId,
					mimeType: schema.assets.mimeType,
					size: schema.assets.size,
					width: schema.assets.width,
					height: schema.assets.height,
					focalPointX: schema.assets.focalPointX,
					focalPointY: schema.assets.focalPointY,
				},
			})
			.from(schema.documentsPolicies)
			.innerJoin(schema.entityVersions, eq(schema.documentsPolicies.id, schema.entityVersions.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
			.innerJoin(schema.entities, eq(schema.entityVersions.entityId, schema.entities.id))
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entities.id),
			)
			.leftJoin(schema.assets, eq(schema.documentsPolicies.documentId, schema.assets.id))
			.where(latestChangedEntityVersionWhere())
			.orderBy(
				asc(schema.documentsPolicies.position),
				asc(schema.documentsPolicies.title),
				asc(schema.entities.id),
			),
		db.query.documentPolicyAliases.findMany({ columns: { key: true, entityId: true } }),
	]);

	const documentsShaped = documents.map(({ slug, entityId, document, ...rest }) => {
		return {
			...rest,
			document: document != null ? toSelectedImage(document, imageGridOptions) : null,
			entityVersion: { entity: { id: entityId, slug } },
		};
	});
	const groupsWithDocuments = groups.map((group) => {
		return {
			...group,
			documentsPolicies: documentsShaped.filter((document) => document.groupId === group.id),
		};
	});
	const ungrouped = documentsShaped.filter((document) => document.groupId == null);

	/** Only published entries can be an alias target, as in the api. */
	const aliasOptions = documentsShaped
		.filter((document) => document.isPublished)
		.map((document) => {
			return { id: document.entityVersion.entity.id, title: document.title };
		})
		.toSorted((a, b) => a.title.localeCompare(b.title));

	/** An alias whose entry is no longer published resolves to nothing, as in the api. */
	const aliasTarget = (key: schema.DocumentPolicyAliasKey) => {
		const entityId = aliasRows.find((row) => row.key === key)?.entityId;
		return aliasOptions.some((option) => option.id === entityId) ? (entityId ?? null) : null;
	};

	const aliases = {
		statutes: aliasTarget("statutes"),
		"internal-rules-of-procedure": aliasTarget("internal-rules-of-procedure"),
	};

	return { aliasOptions, aliases, groups: groupsWithDocuments, ungrouped };
}

export async function getDocumentPolicyGroupOptionsForAdmin(currentUser: Pick<User, "role">) {
	assertAdminUser(currentUser);

	return db.query.documentPolicyGroups.findMany({
		columns: { id: true, label: true },
		orderBy(t) {
			return [asc(t.position), asc(t.label)];
		},
	});
}

async function getDocumentOrPolicyVersion(versionId: string) {
	const documentOrPolicy = await db.query.documentsPolicies.findFirst({
		where: { id: versionId },
		columns: {
			id: true,
			title: true,
			summary: true,
			url: true,
			linkUrl: true,
			groupId: true,
		},
		with: {
			entityVersion: {
				columns: { id: true },
				with: { entity: { columns: { id: true, slug: true } } },
			},
			document: { columns: { key: true, label: true } },
		},
	});

	if (documentOrPolicy == null) {
		return null;
	}

	const { document } = documentOrPolicy;

	return {
		...documentOrPolicy,
		document:
			document != null
				? {
						...document,
						url: images.generateSignedImageUrl({ key: document.key, options: imageGridOptions })
							.url,
						downloadUrl: `/api/assets/download?key=${encodeURIComponent(document.key)}`,
					}
				: null,
	};
}

export async function getDocumentOrPolicyDetailsForAdmin(
	currentUser: Pick<User, "role">,
	params: DetailsParams,
) {
	const version = await getDetailsVersionForAdmin(currentUser, {
		entityType: "documents_policies",
		...params,
	});

	if (version == null) {
		return null;
	}

	const [documentOrPolicy, contentBlocks] = await Promise.all([
		getDocumentOrPolicyVersion(version.versionId),
		getResolvedEntityContentBlocks(version.versionId, "description"),
	]);

	if (documentOrPolicy == null) {
		return null;
	}

	return { ...version, contentBlocks, documentOrPolicy };
}

/** Creates the draft to edit when the document has none yet. */
export async function getDocumentOrPolicyEditDataForAdmin(
	currentUser: Pick<User, "role">,
	slug: string,
) {
	const version = await getEditVersionForAdmin(currentUser, {
		entityType: "documents_policies",
		slug,
	});

	if (version == null) {
		return null;
	}

	const [documentOrPolicy, contentBlocks] = await Promise.all([
		getDocumentOrPolicyVersion(version.versionId),
		getEntityContentBlocks(version.versionId, "description"),
	]);

	if (documentOrPolicy == null) {
		return null;
	}

	return { ...version, contentBlocks, documentOrPolicy };
}

export type DocumentsPoliciesWithEntities = Awaited<ReturnType<typeof getDocumentsPolicies>>;
export type DocumentOrPolicyWithEntities = Awaited<ReturnType<typeof getDocumentOrPolicyById>>;
