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
import { getSocialMediaOptions, getSocialMediaOptionsByIds } from "@/lib/data/social-media";
import { db } from "@/lib/db";
import { matchesAllTerms } from "@/lib/db/search";
import { alias, and, count, desc, eq, sql } from "@/lib/db/sql";

export type ProjectsSort = "name" | "acronym" | "funding" | "scope";

interface GetProjectsParams {
	limit: number;
	offset: number;
	q?: string;
	sort?: ProjectsSort;
	dir?: "asc" | "desc";
}

export interface ProjectsResult {
	data: Array<
		Pick<schema.Project, "acronym" | "duration" | "funding" | "id" | "name"> & {
			documentId: string;
			entity: Pick<schema.Entity, "slug">;
			hasDraft: boolean;
			isPublished: boolean;
			scope: Pick<schema.ProjectScope, "id" | "scope">;
			updatedAt: Date;
		}
	>;
	limit: number;
	offset: number;
	total: number;
}

export async function getProjects(params: Readonly<GetProjectsParams>): Promise<ProjectsResult> {
	const { limit, offset, q, sort = "name", dir = "asc" } = params;
	const query = q?.trim();
	const where = matchesAllTerms(query, schema.projects.name, schema.projects.acronym);
	// Ties on the sorted column are broken by name, then id: without a total order postgres is
	// free to return tied rows differently per query, so a row can appear on two paginated pages
	// -- or on none.
	const orderBy = [
		sort === "acronym"
			? dir === "asc"
				? sql`${schema.projects.acronym} ASC NULLS LAST`
				: sql`${schema.projects.acronym} DESC NULLS LAST`
			: sort === "funding"
				? dir === "asc"
					? sql`${schema.projects.funding} ASC NULLS LAST`
					: sql`${schema.projects.funding} DESC NULLS LAST`
				: sort === "scope"
					? dir === "asc"
						? schema.projectScopes.scope
						: desc(schema.projectScopes.scope)
					: dir === "asc"
						? schema.projects.name
						: desc(schema.projects.name),
		schema.projects.name,
		schema.projects.id,
	];

	const pickedVersion = sql`COALESCE(${schema.documentLifecycle.draftId}, ${schema.documentLifecycle.publishedId})`;
	const versionPick = sql`${schema.entityVersions.id} = ${pickedVersion}`;

	const [data, aggregate] = await Promise.all([
		db
			.select({
				acronym: schema.projects.acronym,
				documentId: schema.entities.id,
				duration: schema.projects.duration,
				funding: schema.projects.funding,
				updatedAt: schema.entityVersions.updatedAt,
				id: schema.projects.id,
				name: schema.projects.name,
				scope: schema.projectScopes.scope,
				scopeId: schema.projectScopes.id,
				slug: schema.entities.slug,
				isPublished: sql<boolean>`${schema.documentLifecycle.publishedId} IS NOT NULL`,
				hasDraft: schema.documentLifecycle.hasDraftChanges,
				status: schema.entityStatus.type,
			})
			.from(schema.projects)
			.innerJoin(schema.entityVersions, eq(schema.projects.id, schema.entityVersions.id))
			.innerJoin(schema.entities, eq(schema.entityVersions.entityId, schema.entities.id))
			.innerJoin(schema.projectScopes, eq(schema.projects.scopeId, schema.projectScopes.id))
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
			.from(schema.projects)
			.innerJoin(schema.entityVersions, eq(schema.projects.id, schema.entityVersions.id))
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entityVersions.entityId),
			)
			.where(and(versionPick, where)),
	]);

	return {
		data: data.map((item) => {
			return {
				acronym: item.acronym,
				documentId: item.documentId,
				duration: item.duration,
				entity: { slug: item.slug },
				funding: item.funding,
				hasDraft: item.hasDraft,
				id: item.id,
				isPublished: item.isPublished,
				name: item.name,
				updatedAt: item.updatedAt,
				scope: {
					id: item.scopeId,
					scope: item.scope,
				},
			};
		}),
		limit,
		offset,
		total: aggregate.at(0)?.total ?? 0,
	};
}

export async function getProjectsForAdmin(
	currentUser: Pick<User, "role">,
	params: Readonly<GetProjectsParams>,
): Promise<ProjectsResult> {
	assertAdminUser(currentUser);

	return getProjects(params);
}

export async function getProjectRoleOptionsForAdmin(currentUser: Pick<User, "role">) {
	assertAdminUser(currentUser);

	return db.query.projectRoles.findMany({
		orderBy: { role: "asc" },
		columns: { id: true, role: true },
	});
}

export async function getProjectCreateDataForAdmin(currentUser: Pick<User, "role">) {
	assertAdminUser(currentUser);

	const [scopes, roles, initialSocialMedia] = await Promise.all([
		db.query.projectScopes.findMany({
			orderBy: {
				scope: "asc",
			},
			columns: {
				id: true,
				scope: true,
			},
		}),
		getProjectRoleOptionsForAdmin(currentUser),
		getSocialMediaOptions(),
	]);

	return { initialSocialMedia, roles, scopes };
}

async function getProjectVersion(versionId: string) {
	const project = await db.query.projects.findFirst({
		where: { id: versionId },
		columns: {
			acronym: true,
			call: true,
			duration: true,
			funding: true,
			id: true,
			name: true,
			summary: true,
			topic: true,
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
			scope: { columns: { id: true, scope: true } },
		},
	});

	if (project == null) {
		return null;
	}

	return {
		...project,
		image: project.image != null ? toSelectedImage(project.image, imageGridOptions) : null,
	};
}

/** Partners as the details page lists them, including units which are not published yet. */
async function getProjectPartnersForDetails(projectDocumentId: string) {
	const unitDocumentLifecycle = alias(schema.documentLifecycle, "unit_document_lifecycle");

	const partners = await db
		.select({
			id: schema.projectsToOrganisationalUnits.id,
			duration: schema.projectsToOrganisationalUnits.duration,
			unitName: schema.organisationalUnits.name,
			unitSlug: schema.entities.slug,
			unitType: schema.organisationalUnitTypes.type,
			roleName: schema.projectRoles.role,
		})
		.from(schema.projectsToOrganisationalUnits)
		.innerJoin(
			schema.entities,
			eq(schema.entities.id, schema.projectsToOrganisationalUnits.unitDocumentId),
		)
		.innerJoin(
			unitDocumentLifecycle,
			eq(unitDocumentLifecycle.documentId, schema.projectsToOrganisationalUnits.unitDocumentId),
		)
		.innerJoin(
			schema.organisationalUnits,
			sql`${schema.organisationalUnits.id} = COALESCE(${unitDocumentLifecycle.publishedId}, ${unitDocumentLifecycle.draftId})`,
		)
		.innerJoin(
			schema.organisationalUnitTypes,
			eq(schema.organisationalUnitTypes.id, schema.organisationalUnits.typeId),
		)
		.innerJoin(
			schema.projectRoles,
			eq(schema.projectRoles.id, schema.projectsToOrganisationalUnits.roleId),
		)
		.where(eq(schema.projectsToOrganisationalUnits.projectDocumentId, projectDocumentId));

	return partners.map((partner) => {
		return { ...partner, duration: partner.duration ?? null };
	});
}

/** Partners as the edit form lists them: only units with a published version. */
async function getProjectPartnersForEdit(projectDocumentId: string) {
	const unitDocumentLifecycle = alias(schema.documentLifecycle, "unit_document_lifecycle");

	const partners = await db
		.select({
			id: schema.projectsToOrganisationalUnits.id,
			unitDocumentId: schema.projectsToOrganisationalUnits.unitDocumentId,
			unitName: schema.organisationalUnits.name,
			roleId: schema.projectsToOrganisationalUnits.roleId,
			roleName: schema.projectRoles.role,
			duration: schema.projectsToOrganisationalUnits.duration,
		})
		.from(schema.projectsToOrganisationalUnits)
		.innerJoin(
			unitDocumentLifecycle,
			eq(unitDocumentLifecycle.documentId, schema.projectsToOrganisationalUnits.unitDocumentId),
		)
		.innerJoin(
			schema.organisationalUnits,
			eq(schema.organisationalUnits.id, unitDocumentLifecycle.publishedId),
		)
		.innerJoin(
			schema.projectRoles,
			eq(schema.projectRoles.id, schema.projectsToOrganisationalUnits.roleId),
		)
		.where(eq(schema.projectsToOrganisationalUnits.projectDocumentId, projectDocumentId));

	return partners.map(({ duration, ...partner }) => {
		return {
			...partner,
			durationStart: duration?.start ?? null,
			durationEnd: duration?.end ?? null,
		};
	});
}

export async function getProjectDetailsForAdmin(
	currentUser: Pick<User, "role">,
	params: DetailsParams,
) {
	const version = await getDetailsVersionForAdmin(currentUser, {
		entityType: "projects",
		...params,
	});

	if (version == null) {
		return null;
	}

	const [project, descriptionContentBlocks, partners, socialMediaLinks, relations] =
		await Promise.all([
			getProjectVersion(version.versionId),
			getResolvedEntityContentBlocks(version.versionId, "description"),
			getProjectPartnersForDetails(version.documentId),
			db.query.projectsToSocialMedia.findMany({
				where: { projectId: version.versionId },
				orderBy: { position: "asc" },
				columns: {},
				with: {
					socialMedia: {
						columns: { id: true, name: true, url: true },
						with: { type: { columns: { type: true } } },
					},
				},
			}),
			getSelectedRelations(version.documentId),
		]);

	if (project == null) {
		return null;
	}

	return {
		...version,
		...relations,
		project: {
			...project,
			descriptionContentBlocks,
			partners,
			socialMedia: socialMediaLinks.map((link) => link.socialMedia),
		},
	};
}

/** Creates the draft to edit when the project has none yet. */
export async function getProjectEditDataForAdmin(currentUser: Pick<User, "role">, slug: string) {
	const version = await getEditVersionForAdmin(currentUser, { entityType: "projects", slug });

	if (version == null) {
		return null;
	}

	const [project, descriptionContentBlocks, initialPartners, socialMediaRows, relations] =
		await Promise.all([
			getProjectVersion(version.versionId),
			getEntityContentBlocks(version.versionId, "description"),
			getProjectPartnersForEdit(version.documentId),
			db.query.projectsToSocialMedia.findMany({
				where: { projectId: version.versionId },
				orderBy: { position: "asc" },
				columns: { socialMediaId: true },
			}),
			getSelectedRelations(version.documentId),
		]);

	if (project == null) {
		return null;
	}

	const initialSocialMediaIds = socialMediaRows.map((row) => row.socialMediaId);
	const selectedSocialMediaItems = await getSocialMediaOptionsByIds(initialSocialMediaIds);

	return {
		...version,
		...relations,
		initialPartners,
		initialSocialMediaIds,
		project: { ...project, descriptionContentBlocks },
		selectedSocialMediaItems,
	};
}
