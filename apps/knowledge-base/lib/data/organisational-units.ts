import type { User } from "@dariah-eric/auth";
/* eslint-disable @typescript-eslint/explicit-module-boundary-types */
import * as schema from "@dariah-eric/database/schema";

import { imageAssetWidth } from "@/config/assets.config";
import {
	latestEditableEntityVersionWhere,
	publishedEntityVersionWhere,
} from "@/lib/data/current-entity-version";
import { canSeeDraftOptions } from "@/lib/data/user-organisational-units";
import { type Database, type Transaction, db } from "@/lib/db";
import { matchesAllTerms } from "@/lib/db/search";
import { and, count, eq, exists, inArray, sql } from "@/lib/db/sql";
import { images } from "@/lib/images";
import type { OrganisationalUnitOption } from "@/lib/organisational-unit-options";

/** The literal union of organisational-unit types (e.g. "institution", "national_consortium"). */
export type OrganisationalUnitType = typeof schema.organisationalUnitTypes.$inferSelect.type;

function formatOrganisationalUnitType(type: string): string {
	return type.replaceAll("_", " ");
}

interface GetOrganisationalUnitsParams {
	/** @default 10 */
	limit?: number;
	/** @default 0 */
	offset?: number;
}

interface GetOrganisationalUnitOptionsParams {
	limit?: number;
	offset?: number;
	q?: string;
	/** Restrict options to a single organisational-unit type (e.g. "institution"). */
	unitType?: OrganisationalUnitType;
	/**
	 * Restrict options to units that hold an `is_located_in` relation to this country document id.
	 * Used to scope, for example, the institution picker on a country edit form.
	 */
	locatedInCountryDocumentId?: string;
	/**
	 * Also offer draft (or draft-only) units, one row per document, if this user may see them.
	 * Delegated dashboards opt in so a coordinator can relate a unit they just created (still a
	 * draft). Pickers that build relations to a _target_ document must leave this off — see
	 * `latestEditableEntityVersionWhere`.
	 */
	includeDraftsFor?: User;
}

export async function getOrganisationalUnitOptions(
	params: GetOrganisationalUnitOptionsParams = {},
	executor: Database | Transaction = db,
): Promise<{ items: Array<OrganisationalUnitOption>; total: number }> {
	const {
		limit = 20,
		offset = 0,
		q,
		unitType,
		locatedInCountryDocumentId,
		includeDraftsFor,
	} = params;
	const query = q?.trim();
	// Match the acronym as well as the name: units are commonly known by their acronym only ("ACDH",
	// "ELDAH"), which is why the institutions and working-groups tables search it too. Searching
	// `entities.label` (which carries the acronym) is not an option here, because it is only
	// populated for published versions and this query also serves draft-including pickers.
	const searchWhere = matchesAllTerms(
		query,
		schema.organisationalUnits.name,
		schema.organisationalUnits.acronym,
	);
	const typeWhere =
		unitType != null ? eq(schema.organisationalUnitTypes.type, unitType) : undefined;
	// Correlated on the outer `entityVersions.entityId` (the unit's document id): keep only units
	// that are `is_located_in` the given country.
	const locatedInWhere =
		locatedInCountryDocumentId != null
			? exists(
					db
						.select({ one: sql`1` })
						.from(schema.organisationalUnitsRelations)
						.innerJoin(
							schema.organisationalUnitStatus,
							eq(schema.organisationalUnitStatus.id, schema.organisationalUnitsRelations.status),
						)
						.where(
							and(
								eq(
									schema.organisationalUnitsRelations.unitDocumentId,
									schema.entityVersions.entityId,
								),
								eq(schema.organisationalUnitStatus.status, "is_located_in"),
								eq(
									schema.organisationalUnitsRelations.relatedUnitDocumentId,
									locatedInCountryDocumentId,
								),
							),
						),
				)
			: undefined;
	const includeDrafts = includeDraftsFor != null && (await canSeeDraftOptions(includeDraftsFor));
	const lifecycleWhere = includeDrafts
		? latestEditableEntityVersionWhere()
		: publishedEntityVersionWhere();
	const where = and(lifecycleWhere, searchWhere, typeWhere, locatedInWhere);

	const [items, aggregate] = await Promise.all([
		executor
			.select({
				documentId: schema.entityVersions.entityId,
				name: schema.organisationalUnits.name,
				type: schema.organisationalUnitTypes.type,
				slug: schema.entities.slug,
				isDraft: sql<boolean>`${schema.documentLifecycle.publishedId} IS NULL`,
			})
			.from(schema.organisationalUnits)
			.innerJoin(schema.entityVersions, eq(schema.organisationalUnits.id, schema.entityVersions.id))
			.innerJoin(schema.entities, eq(schema.entities.id, schema.entityVersions.entityId))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
			.innerJoin(
				schema.organisationalUnitTypes,
				eq(schema.organisationalUnitTypes.id, schema.organisationalUnits.typeId),
			)
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entityVersions.entityId),
			)
			.where(where)
			.orderBy(schema.organisationalUnits.name, schema.organisationalUnits.id)
			.limit(limit)
			.offset(offset),
		executor
			.select({ total: count() })
			.from(schema.organisationalUnits)
			.innerJoin(schema.entityVersions, eq(schema.organisationalUnits.id, schema.entityVersions.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
			.innerJoin(
				schema.organisationalUnitTypes,
				eq(schema.organisationalUnitTypes.id, schema.organisationalUnits.typeId),
			)
			.where(where),
	]);

	return {
		items: items.map((item) => {
			return {
				documentId: item.documentId,
				name: item.name,
				description: formatOrganisationalUnitType(item.type),
				type: item.type,
				slug: item.slug,
				isDraft: item.isDraft,
			};
		}),
		total: aggregate.at(0)?.total ?? 0,
	};
}

export async function getOrganisationalUnitOptionsByDocumentIds(
	documentIds: ReadonlyArray<string>,
) {
	if (documentIds.length === 0) {
		return [];
	}

	const rows = await db
		.select({
			documentId: schema.entityVersions.entityId,
			name: schema.organisationalUnits.name,
			type: schema.organisationalUnitTypes.type,
			slug: schema.entities.slug,
		})
		.from(schema.organisationalUnits)
		.innerJoin(schema.entityVersions, eq(schema.organisationalUnits.id, schema.entityVersions.id))
		.innerJoin(schema.entities, eq(schema.entities.id, schema.entityVersions.entityId))
		.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
		.innerJoin(
			schema.organisationalUnitTypes,
			eq(schema.organisationalUnitTypes.id, schema.organisationalUnits.typeId),
		)
		.where(
			and(publishedEntityVersionWhere(), inArray(schema.entityVersions.entityId, [...documentIds])),
		)
		.orderBy(schema.organisationalUnits.name);

	const itemByDocumentId = new Map(
		rows.map(
			(row) =>
				[
					row.documentId,
					{
						documentId: row.documentId,
						name: row.name,
						description: formatOrganisationalUnitType(row.type),
						type: row.type,
						slug: row.slug,
					},
				] as const,
		),
	);

	return documentIds.flatMap((documentId) => {
		const item = itemByDocumentId.get(documentId);
		return item != null ? [item] : [];
	});
}

export async function getOrganisationalUnits(params: GetOrganisationalUnitsParams) {
	const { limit = 10, offset = 0 } = params;

	const [items, aggregate] = await Promise.all([
		db.query.organisationalUnits.findMany({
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
				image: {
					columns: {
						key: true,
					},
				},
			},
			orderBy: { entityVersion: { updatedAt: "desc" } },
			limit,
			offset,
		}),
		db
			.select({ total: count() })
			.from(schema.organisationalUnits)
			.innerJoin(schema.entityVersions, eq(schema.organisationalUnits.id, schema.entityVersions.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id)),
	]);

	const total = aggregate.at(0)?.total ?? 0;

	const data = items.map((item) => {
		const { entityVersion, ...rest } = item;
		const base = {
			...rest,
			entity: { slug: entityVersion.entity.slug, updatedAt: entityVersion.updatedAt },
		};
		if (!item.image) {
			return base;
		}
		const image = images.generateSignedImageUrl({
			key: item.image.key,
			options: { width: imageAssetWidth.preview },
		});

		return { ...base, image };
	});

	return { data, limit, offset, total };
}

interface GetOrganisationalUnitByIdParams {
	id: schema.OrganisationalUnit["id"];
}

export async function getOrganisationalUnitById(params: GetOrganisationalUnitByIdParams) {
	const { id } = params;

	const item = await db.query.organisationalUnits.findFirst({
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

	const { entityVersion, ...rest } = item;
	const base = { ...rest, entity: entityVersion.entity };

	if (!item.image) {
		return base;
	}
	const image = images.generateSignedImageUrl({
		key: item.image.key,
		options: { width: imageAssetWidth.featured },
	});

	const data = { ...base, image };

	return data;
}

export type OrganisationalUnitsWithEntities = Awaited<ReturnType<typeof getOrganisationalUnits>>;
export type OrganisationalUnitWithEntities = Awaited<ReturnType<typeof getOrganisationalUnitById>>;

/**
 * Whether every id in `documentIds` is a published organisational unit. Relation foreign keys only
 * reference `entities`, so submitted ids have to be checked to be organisational units at all.
 */
export async function arePublishedOrganisationalUnitDocuments(
	documentIds: ReadonlyArray<string>,
	queryDb: Database | Transaction = db,
): Promise<boolean> {
	const uniqueDocumentIds = [...new Set(documentIds)];
	if (uniqueDocumentIds.length === 0) {
		return true;
	}

	const rows = await queryDb
		.select({ documentId: schema.documentLifecycle.documentId })
		.from(schema.documentLifecycle)
		.innerJoin(
			schema.organisationalUnits,
			eq(schema.organisationalUnits.id, schema.documentLifecycle.publishedId),
		)
		.where(inArray(schema.documentLifecycle.documentId, uniqueDocumentIds));

	return rows.length === uniqueDocumentIds.length;
}
