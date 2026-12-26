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
import { getPersonArticles } from "@/lib/data/article-contributors";
import { assertAdminUser } from "@/lib/data/assert-admin-user";
import { getPersonContributions } from "@/lib/data/contributions";
import { getPersonSocialMedia } from "@/lib/data/person-social-media";
import {
	selectedImageColumns,
	selectedImageWith,
	toSelectedImage,
} from "@/lib/data/selected-image";
import { db } from "@/lib/db";
import { matchesAllTerms } from "@/lib/db/search";
import { and, count, desc, eq, sql } from "@/lib/db/sql";

export type PersonsSort = "name" | "email" | "orcid";

interface GetPersonsParams {
	limit: number;
	offset: number;
	q?: string;
	sort?: PersonsSort;
	dir?: "asc" | "desc";
}

export interface PersonsResult {
	data: Array<
		Pick<schema.Person, "email" | "id" | "name" | "orcid"> & {
			documentId: string;
			entity: Pick<schema.Entity, "slug">;
			hasDraft: boolean;
			isPublished: boolean;
			updatedAt: Date;
		}
	>;
	limit: number;
	offset: number;
	total: number;
}

export async function getPersons(params: Readonly<GetPersonsParams>): Promise<PersonsResult> {
	const { limit, offset, q, sort = "name", dir = "asc" } = params;
	const query = q?.trim();
	const where = matchesAllTerms(query, schema.persons.name);
	// Ties on the sorted column are broken by name, then id: without a total order postgres is
	// free to return tied rows differently per query, so a row can appear on two paginated pages
	// -- or on none.
	const orderBy = [
		sort === "email"
			? dir === "asc"
				? sql`${schema.persons.email} ASC NULLS LAST`
				: sql`${schema.persons.email} DESC NULLS LAST`
			: sort === "orcid"
				? dir === "asc"
					? sql`${schema.persons.orcid} ASC NULLS LAST`
					: sql`${schema.persons.orcid} DESC NULLS LAST`
				: dir === "asc"
					? schema.persons.sortName
					: desc(schema.persons.sortName),
		schema.persons.sortName,
		schema.persons.id,
	];

	const pickedVersion = sql`COALESCE(${schema.documentLifecycle.draftId}, ${schema.documentLifecycle.publishedId})`;
	const versionPick = sql`${schema.entityVersions.id} = ${pickedVersion}`;

	const [data, aggregate] = await Promise.all([
		db
			.select({
				documentId: schema.entities.id,
				email: schema.persons.email,
				id: schema.persons.id,
				name: schema.persons.name,
				orcid: schema.persons.orcid,
				slug: schema.entities.slug,
				updatedAt: schema.entityVersions.updatedAt,
				isPublished: sql<boolean>`${schema.documentLifecycle.publishedId} IS NOT NULL`,
				hasDraft: schema.documentLifecycle.hasDraftChanges,
				status: schema.entityStatus.type,
			})
			.from(schema.persons)
			.innerJoin(schema.entityVersions, eq(schema.persons.id, schema.entityVersions.id))
			.innerJoin(schema.entities, eq(schema.entityVersions.entityId, schema.entities.id))
			.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entities.id),
			)
			.where(and(versionPick, where))
			.orderBy(...orderBy)
			.limit(limit)
			.offset(offset),
		db
			.select({ total: count() })
			.from(schema.persons)
			.innerJoin(schema.entityVersions, eq(schema.persons.id, schema.entityVersions.id))
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entityVersions.entityId),
			)
			.where(and(versionPick, where)),
	]);

	return {
		data: data.map((item) => {
			return {
				documentId: item.documentId,
				email: item.email,
				entity: { slug: item.slug },
				hasDraft: item.hasDraft,
				id: item.id,
				isPublished: item.isPublished,
				name: item.name,
				orcid: item.orcid,
				updatedAt: item.updatedAt,
			};
		}),
		limit,
		offset,
		total: aggregate.at(0)?.total ?? 0,
	};
}

export async function getPersonsForAdmin(
	currentUser: Pick<User, "role">,
	params: Readonly<GetPersonsParams>,
): Promise<PersonsResult> {
	assertAdminUser(currentUser);

	return getPersons(params);
}

async function getPersonVersion(versionId: string) {
	const person = await db.query.persons.findFirst({
		where: { id: versionId },
		columns: {
			id: true,
			email: true,
			name: true,
			orcid: true,
			sortName: true,
			imageCaption: true,
			imageCaptionMode: true,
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

	if (person == null) {
		return null;
	}

	return {
		...person,
		image: person.image != null ? toSelectedImage(person.image, imageGridOptions) : null,
	};
}

export async function getPersonDetailsForAdmin(
	currentUser: Pick<User, "role">,
	params: DetailsParams,
) {
	const version = await getDetailsVersionForAdmin(currentUser, {
		entityType: "persons",
		...params,
	});

	if (version == null) {
		return null;
	}

	const [person, biographyContentBlocks, contributions, socialMedia, articles] = await Promise.all([
		getPersonVersion(version.versionId),
		getResolvedEntityContentBlocks(version.versionId, "biography"),
		getPersonContributions(version.documentId),
		getPersonSocialMedia(db, version.versionId),
		getPersonArticles(version.documentId),
	]);

	if (person == null) {
		return null;
	}

	return {
		...version,
		articles,
		contributions,
		person: { ...person, biographyContentBlocks, socialMedia },
	};
}

/** Creates the draft to edit when the document has none yet. */
export async function getPersonEditDataForAdmin(currentUser: Pick<User, "role">, slug: string) {
	const version = await getEditVersionForAdmin(currentUser, { entityType: "persons", slug });

	if (version == null) {
		return null;
	}

	const [person, biographyContentBlocks, contributions, socialMedia] = await Promise.all([
		getPersonVersion(version.versionId),
		getEntityContentBlocks(version.versionId, "biography"),
		getPersonContributions(version.documentId),
		getPersonSocialMedia(db, version.versionId),
	]);

	if (person == null) {
		return null;
	}

	return {
		...version,
		contributions,
		person: { ...person, biographyContentBlocks, socialMedia },
	};
}
