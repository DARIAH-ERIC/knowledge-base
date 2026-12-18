/**
 * Relation-rich records for the JSON downloads of the admin list screens. The list loaders decide
 * which rows an export holds and in which order; the functions here add, by id, the fields and
 * relations the tables leave out.
 *
 * Documents are resolved to their latest editable version (the draft when there is one, otherwise
 * the published version), the same rule the admin lists and detail screens show.
 */

import * as schema from "@dariah-eric/database/schema";

import { type Database, type Transaction, db } from "@/lib/db";
import { alias, eq, inArray, or, sql } from "@/lib/db/sql";

// ---------------------------------------------------------------------------
// Shared shapes
// ---------------------------------------------------------------------------

export interface ExportDuration {
	start: string | null;
	end: string | null;
}

export function toExportDuration(
	duration: { start?: Date | null; end?: Date | null } | null | undefined,
): ExportDuration | null {
	if (duration == null) {
		return null;
	}

	return {
		start: duration.start?.toISOString() ?? null,
		end: duration.end?.toISOString() ?? null,
	};
}

export interface OrganisationalUnitReference {
	documentId: string;
	slug: string;
	name: string;
	acronym: string | null;
	type: string;
	sshocMarketplaceActorId: number | null;
}

export interface PersonReference {
	documentId: string;
	slug: string;
	name: string;
}

export interface ProjectReference {
	documentId: string;
	slug: string;
	name: string;
	acronym: string | null;
}

export interface ServiceReference {
	id: string;
	name: string;
	type: string;
	status: string;
	sshocMarketplaceId: string | null;
}

export interface SocialMediaExport {
	id: string;
	name: string;
	type: string;
	url: string;
	duration: ExportDuration | null;
}

function groupBy<TKey, TValue>(
	values: ReadonlyArray<TValue>,
	getKey: (value: TValue) => TKey,
): Map<TKey, Array<TValue>> {
	const groups = new Map<TKey, Array<TValue>>();

	for (const value of values) {
		const key = getKey(value);
		const group = groups.get(key);

		if (group == null) {
			groups.set(key, [value]);
		} else {
			group.push(value);
		}
	}

	return groups;
}

/**
 * Adds columns only the list loader computes (e.g. a country's current membership status) to an
 * export record, after its own fields and before its relation lists, which keeps the record
 * readable top to bottom.
 */
export function withListFields<TDetails extends object, TFields extends object>(
	details: TDetails,
	listFields: TFields,
): TDetails & TFields {
	const entries = Object.entries(details);
	const index = entries.findIndex(([, value]) => Array.isArray(value));
	const position = index === -1 ? entries.length : index;

	return Object.fromEntries([
		...entries.slice(0, position),
		...Object.entries(listFields),
		...entries.slice(position),
	]) as TDetails & TFields;
}

/** Export records in the order of the list rows they were loaded for. */
export function inListOrder<TDetails, TRow>(
	rows: ReadonlyArray<TRow>,
	details: ReadonlyMap<string, TDetails>,
	getKey: (row: TRow) => string,
	getListFields?: (row: TRow) => object,
): Array<TDetails> {
	return rows.flatMap((row) => {
		const record = details.get(getKey(row));

		if (record == null) {
			return [];
		}

		return [
			getListFields != null ? withListFields(record as object, getListFields(row)) : record,
		] as Array<TDetails>;
	});
}

function unique<T>(values: Iterable<T>): Array<T> {
	return [...new Set(values)];
}

/** Version row id of a document: the draft when there is one, otherwise the published version. */
const latestVersionId = sql`COALESCE(${schema.documentLifecycle.draftId}, ${schema.documentLifecycle.publishedId})`;

// ---------------------------------------------------------------------------
// References: the identifying fields of a related document
// ---------------------------------------------------------------------------

export async function getOrganisationalUnitReferences(
	documentIds: ReadonlyArray<string>,
	database: Database | Transaction = db,
): Promise<Map<string, OrganisationalUnitReference>> {
	const ids = unique(documentIds);

	if (ids.length === 0) {
		return new Map();
	}

	const rows = await database
		.select({
			documentId: schema.entities.id,
			slug: schema.entities.slug,
			name: schema.organisationalUnits.name,
			acronym: schema.organisationalUnits.acronym,
			type: schema.organisationalUnitTypes.type,
			sshocMarketplaceActorId: schema.organisationalUnits.sshocMarketplaceActorId,
		})
		.from(schema.entities)
		.innerJoin(
			schema.documentLifecycle,
			eq(schema.documentLifecycle.documentId, schema.entities.id),
		)
		.innerJoin(
			schema.organisationalUnits,
			sql`${schema.organisationalUnits.id} = ${latestVersionId}`,
		)
		.innerJoin(
			schema.organisationalUnitTypes,
			eq(schema.organisationalUnitTypes.id, schema.organisationalUnits.typeId),
		)
		.where(inArray(schema.entities.id, ids));

	return new Map(rows.map((row) => [row.documentId, row]));
}

export async function getPersonReferences(
	documentIds: ReadonlyArray<string>,
	database: Database | Transaction = db,
): Promise<Map<string, PersonReference>> {
	const ids = unique(documentIds);

	if (ids.length === 0) {
		return new Map();
	}

	const rows = await database
		.select({
			documentId: schema.entities.id,
			slug: schema.entities.slug,
			name: schema.persons.name,
		})
		.from(schema.entities)
		.innerJoin(
			schema.documentLifecycle,
			eq(schema.documentLifecycle.documentId, schema.entities.id),
		)
		.innerJoin(schema.persons, sql`${schema.persons.id} = ${latestVersionId}`)
		.where(inArray(schema.entities.id, ids));

	return new Map(rows.map((row) => [row.documentId, row]));
}

export async function getProjectReferences(
	documentIds: ReadonlyArray<string>,
	database: Database | Transaction = db,
): Promise<Map<string, ProjectReference>> {
	const ids = unique(documentIds);

	if (ids.length === 0) {
		return new Map();
	}

	const rows = await database
		.select({
			documentId: schema.entities.id,
			slug: schema.entities.slug,
			name: schema.projects.name,
			acronym: schema.projects.acronym,
		})
		.from(schema.entities)
		.innerJoin(
			schema.documentLifecycle,
			eq(schema.documentLifecycle.documentId, schema.entities.id),
		)
		.innerJoin(schema.projects, sql`${schema.projects.id} = ${latestVersionId}`)
		.where(inArray(schema.entities.id, ids));

	return new Map(rows.map((row) => [row.documentId, row]));
}

/** Resolves a reference, falling back to the bare id should the document have no version. */
export function resolveReference<T extends { documentId: string }>(
	references: Map<string, T>,
	documentId: string,
): T | { documentId: string } {
	return references.get(documentId) ?? { documentId };
}

function getServiceReferences(
	serviceIds: ReadonlyArray<string>,
	database: Database | Transaction = db,
) {
	const ids = unique(serviceIds);

	if (ids.length === 0) {
		return Promise.resolve([]);
	}

	return database
		.select({
			id: schema.services.id,
			name: schema.services.name,
			type: schema.serviceTypes.type,
			status: schema.serviceStatuses.status,
			sshocMarketplaceId: schema.services.sshocMarketplaceId,
		})
		.from(schema.services)
		.innerJoin(schema.serviceTypes, eq(schema.serviceTypes.id, schema.services.typeId))
		.innerJoin(schema.serviceStatuses, eq(schema.serviceStatuses.id, schema.services.statusId))
		.where(inArray(schema.services.id, ids));
}

// ---------------------------------------------------------------------------
// Social media
// ---------------------------------------------------------------------------

const socialMediaColumns = {
	id: schema.socialMedia.id,
	name: schema.socialMedia.name,
	type: schema.socialMediaTypes.type,
	url: schema.socialMedia.url,
	duration: schema.socialMedia.duration,
};

function toSocialMediaExport(row: {
	id: string;
	name: string;
	type: string;
	url: string;
	duration: { start?: Date; end?: Date } | null;
}): SocialMediaExport {
	return {
		id: row.id,
		name: row.name,
		type: row.type,
		url: row.url,
		duration: toExportDuration(row.duration),
	};
}

// ---------------------------------------------------------------------------
// Organisational units (countries, governance bodies, institutions, ...)
// ---------------------------------------------------------------------------

export interface OrganisationalUnitRelationExport {
	id: string;
	source: OrganisationalUnitReference | { documentId: string };
	relation: string;
	target: OrganisationalUnitReference | { documentId: string };
	duration: ExportDuration | null;
	description: string | null;
}

export interface OrganisationalUnitExportDetails {
	documentId: string;
	slug: string;
	name: string;
	acronym: string | null;
	type: string;
	summary: string | null;
	email: string | null;
	mailingList: string | null;
	ror: string | null;
	sshocMarketplaceActorId: number | null;
	metadata: unknown;
	isPublished: boolean;
	hasDraftChanges: boolean;
	/** Unit-to-unit relations in either direction: this unit is the source or the target. */
	relations: Array<OrganisationalUnitRelationExport>;
	persons: Array<{
		id: string;
		person: PersonReference | { documentId: string };
		role: string;
		duration: ExportDuration | null;
		description: string | null;
	}>;
	services: Array<{ role: string; service: ServiceReference }>;
	projects: Array<{
		id: string;
		project: ProjectReference | { documentId: string };
		role: string;
		duration: ExportDuration | null;
	}>;
	socialMedia: Array<SocialMediaExport>;
}

export async function getOrganisationalUnitExportDetails(
	documentIds: ReadonlyArray<string>,
	database: Database | Transaction = db,
): Promise<Map<string, OrganisationalUnitExportDetails>> {
	const ids = unique(documentIds);

	if (ids.length === 0) {
		return new Map();
	}

	const [units, relations, personRoles, serviceRoles, projectRoles, socialMedia] =
		await Promise.all([
			database
				.select({
					documentId: schema.entities.id,
					slug: schema.entities.slug,
					name: schema.organisationalUnits.name,
					acronym: schema.organisationalUnits.acronym,
					type: schema.organisationalUnitTypes.type,
					summary: schema.organisationalUnits.summary,
					email: schema.organisationalUnits.email,
					mailingList: schema.organisationalUnits.mailingList,
					ror: schema.organisationalUnits.ror,
					sshocMarketplaceActorId: schema.organisationalUnits.sshocMarketplaceActorId,
					metadata: schema.organisationalUnits.metadata,
					isPublished: sql<boolean>`${schema.documentLifecycle.publishedId} IS NOT NULL`,
					hasDraftChanges: schema.documentLifecycle.hasDraftChanges,
				})
				.from(schema.entities)
				.innerJoin(
					schema.documentLifecycle,
					eq(schema.documentLifecycle.documentId, schema.entities.id),
				)
				.innerJoin(
					schema.organisationalUnits,
					sql`${schema.organisationalUnits.id} = ${latestVersionId}`,
				)
				.innerJoin(
					schema.organisationalUnitTypes,
					eq(schema.organisationalUnitTypes.id, schema.organisationalUnits.typeId),
				)
				.where(inArray(schema.entities.id, ids)),
			database
				.select({
					id: schema.organisationalUnitsRelations.id,
					sourceDocumentId: schema.organisationalUnitsRelations.unitDocumentId,
					targetDocumentId: schema.organisationalUnitsRelations.relatedUnitDocumentId,
					relation: schema.organisationalUnitStatus.status,
					duration: schema.organisationalUnitsRelations.duration,
					description: schema.organisationalUnitsRelations.description,
				})
				.from(schema.organisationalUnitsRelations)
				.innerJoin(
					schema.organisationalUnitStatus,
					eq(schema.organisationalUnitStatus.id, schema.organisationalUnitsRelations.status),
				)
				.where(
					or(
						inArray(schema.organisationalUnitsRelations.unitDocumentId, ids),
						inArray(schema.organisationalUnitsRelations.relatedUnitDocumentId, ids),
					),
				)
				.orderBy(
					sql`LOWER(${schema.organisationalUnitsRelations.duration}) ASC`,
					schema.organisationalUnitsRelations.id,
				),
			database
				.select({
					id: schema.personsToOrganisationalUnits.id,
					unitDocumentId: schema.personsToOrganisationalUnits.organisationalUnitDocumentId,
					personDocumentId: schema.personsToOrganisationalUnits.personDocumentId,
					role: schema.personRoleTypes.type,
					duration: schema.personsToOrganisationalUnits.duration,
					description: schema.personsToOrganisationalUnits.description,
				})
				.from(schema.personsToOrganisationalUnits)
				.innerJoin(
					schema.personRoleTypes,
					eq(schema.personRoleTypes.id, schema.personsToOrganisationalUnits.roleTypeId),
				)
				.where(inArray(schema.personsToOrganisationalUnits.organisationalUnitDocumentId, ids))
				.orderBy(
					sql`LOWER(${schema.personsToOrganisationalUnits.duration}) ASC`,
					schema.personsToOrganisationalUnits.id,
				),
			database
				.select({
					unitDocumentId: schema.servicesToOrganisationalUnits.organisationalUnitDocumentId,
					serviceId: schema.servicesToOrganisationalUnits.serviceId,
					role: schema.organisationalUnitServiceRoles.role,
				})
				.from(schema.servicesToOrganisationalUnits)
				.innerJoin(
					schema.organisationalUnitServiceRoles,
					eq(schema.organisationalUnitServiceRoles.id, schema.servicesToOrganisationalUnits.roleId),
				)
				.where(inArray(schema.servicesToOrganisationalUnits.organisationalUnitDocumentId, ids)),
			database
				.select({
					id: schema.projectsToOrganisationalUnits.id,
					unitDocumentId: schema.projectsToOrganisationalUnits.unitDocumentId,
					projectDocumentId: schema.projectsToOrganisationalUnits.projectDocumentId,
					role: schema.projectRoles.role,
					duration: schema.projectsToOrganisationalUnits.duration,
				})
				.from(schema.projectsToOrganisationalUnits)
				.innerJoin(
					schema.projectRoles,
					eq(schema.projectRoles.id, schema.projectsToOrganisationalUnits.roleId),
				)
				.where(inArray(schema.projectsToOrganisationalUnits.unitDocumentId, ids))
				.orderBy(schema.projectsToOrganisationalUnits.id),
			database
				.select({ unitDocumentId: schema.entities.id, ...socialMediaColumns })
				.from(schema.entities)
				.innerJoin(
					schema.documentLifecycle,
					eq(schema.documentLifecycle.documentId, schema.entities.id),
				)
				.innerJoin(
					schema.organisationalUnitsToSocialMedia,
					sql`${schema.organisationalUnitsToSocialMedia.organisationalUnitId} = ${latestVersionId}`,
				)
				.innerJoin(
					schema.socialMedia,
					eq(schema.socialMedia.id, schema.organisationalUnitsToSocialMedia.socialMediaId),
				)
				.innerJoin(
					schema.socialMediaTypes,
					eq(schema.socialMediaTypes.id, schema.socialMedia.typeId),
				)
				.where(inArray(schema.entities.id, ids))
				.orderBy(schema.organisationalUnitsToSocialMedia.position),
		]);

	const [unitReferences, personReferences, projectReferences, services] = await Promise.all([
		getOrganisationalUnitReferences(
			relations.flatMap((relation) => [relation.sourceDocumentId, relation.targetDocumentId]),
			database,
		),
		getPersonReferences(
			personRoles.map((row) => row.personDocumentId),
			database,
		),
		getProjectReferences(
			projectRoles.map((row) => row.projectDocumentId),
			database,
		),
		getServiceReferences(
			serviceRoles.map((row) => row.serviceId),
			database,
		),
	]);

	const servicesById = new Map(services.map((service) => [service.id, service]));
	const relationsByUnit = new Map<string, Array<OrganisationalUnitRelationExport>>();

	for (const relation of relations) {
		const entry: OrganisationalUnitRelationExport = {
			id: relation.id,
			source: resolveReference(unitReferences, relation.sourceDocumentId),
			relation: relation.relation,
			target: resolveReference(unitReferences, relation.targetDocumentId),
			duration: toExportDuration(relation.duration),
			description: relation.description,
		};

		// A relation between two exported units belongs to both of them.
		for (const documentId of unique([relation.sourceDocumentId, relation.targetDocumentId])) {
			const group = relationsByUnit.get(documentId);
			if (group == null) {
				relationsByUnit.set(documentId, [entry]);
			} else {
				group.push(entry);
			}
		}
	}

	const personRolesByUnit = groupBy(personRoles, (row) => row.unitDocumentId);
	const serviceRolesByUnit = groupBy(serviceRoles, (row) => row.unitDocumentId);
	const projectRolesByUnit = groupBy(projectRoles, (row) => row.unitDocumentId);
	const socialMediaByUnit = groupBy(socialMedia, (row) => row.unitDocumentId);

	return new Map(
		units.map((unit) => {
			const details: OrganisationalUnitExportDetails = {
				...unit,
				relations: relationsByUnit.get(unit.documentId) ?? [],
				persons: (personRolesByUnit.get(unit.documentId) ?? []).map((row) => {
					return {
						id: row.id,
						person: resolveReference(personReferences, row.personDocumentId),
						role: row.role,
						duration: toExportDuration(row.duration),
						description: row.description,
					};
				}),
				services: (serviceRolesByUnit.get(unit.documentId) ?? []).flatMap((row) => {
					const service = servicesById.get(row.serviceId);
					return service != null ? [{ role: row.role, service }] : [];
				}),
				projects: (projectRolesByUnit.get(unit.documentId) ?? []).map((row) => {
					return {
						id: row.id,
						project: resolveReference(projectReferences, row.projectDocumentId),
						role: row.role,
						duration: toExportDuration(row.duration),
					};
				}),
				socialMedia: (socialMediaByUnit.get(unit.documentId) ?? []).map(toSocialMediaExport),
			};

			return [unit.documentId, details];
		}),
	);
}

// ---------------------------------------------------------------------------
// Persons
// ---------------------------------------------------------------------------

export interface PersonExportDetails {
	documentId: string;
	slug: string;
	name: string;
	sortName: string;
	email: string | null;
	orcid: string | null;
	isPublished: boolean;
	hasDraftChanges: boolean;
	roles: Array<{
		id: string;
		organisationalUnit: OrganisationalUnitReference | { documentId: string };
		role: string;
		duration: ExportDuration | null;
		description: string | null;
	}>;
	socialMedia: Array<{ type: string; url: string; label: string | null }>;
}

export async function getPersonExportDetails(
	documentIds: ReadonlyArray<string>,
	database: Database | Transaction = db,
): Promise<Map<string, PersonExportDetails>> {
	const ids = unique(documentIds);

	if (ids.length === 0) {
		return new Map();
	}

	const [persons, roles, socialMedia] = await Promise.all([
		database
			.select({
				documentId: schema.entities.id,
				slug: schema.entities.slug,
				name: schema.persons.name,
				sortName: schema.persons.sortName,
				email: schema.persons.email,
				orcid: schema.persons.orcid,
				isPublished: sql<boolean>`${schema.documentLifecycle.publishedId} IS NOT NULL`,
				hasDraftChanges: schema.documentLifecycle.hasDraftChanges,
			})
			.from(schema.entities)
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entities.id),
			)
			.innerJoin(schema.persons, sql`${schema.persons.id} = ${latestVersionId}`)
			.where(inArray(schema.entities.id, ids)),
		database
			.select({
				id: schema.personsToOrganisationalUnits.id,
				personDocumentId: schema.personsToOrganisationalUnits.personDocumentId,
				unitDocumentId: schema.personsToOrganisationalUnits.organisationalUnitDocumentId,
				role: schema.personRoleTypes.type,
				duration: schema.personsToOrganisationalUnits.duration,
				description: schema.personsToOrganisationalUnits.description,
			})
			.from(schema.personsToOrganisationalUnits)
			.innerJoin(
				schema.personRoleTypes,
				eq(schema.personRoleTypes.id, schema.personsToOrganisationalUnits.roleTypeId),
			)
			.where(inArray(schema.personsToOrganisationalUnits.personDocumentId, ids))
			.orderBy(
				sql`LOWER(${schema.personsToOrganisationalUnits.duration}) ASC`,
				schema.personsToOrganisationalUnits.id,
			),
		database
			.select({
				personDocumentId: schema.entities.id,
				type: schema.personSocialMediaTypes.type,
				url: schema.personSocialMedia.url,
				label: schema.personSocialMedia.label,
			})
			.from(schema.entities)
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entities.id),
			)
			.innerJoin(
				schema.personSocialMedia,
				sql`${schema.personSocialMedia.personId} = ${latestVersionId}`,
			)
			.innerJoin(
				schema.personSocialMediaTypes,
				eq(schema.personSocialMediaTypes.id, schema.personSocialMedia.typeId),
			)
			.where(inArray(schema.entities.id, ids))
			.orderBy(schema.personSocialMedia.position),
	]);

	const unitReferences = await getOrganisationalUnitReferences(
		roles.map((row) => row.unitDocumentId),
		database,
	);
	const rolesByPerson = groupBy(roles, (row) => row.personDocumentId);
	const socialMediaByPerson = groupBy(socialMedia, (row) => row.personDocumentId);

	return new Map(
		persons.map((person) => {
			const details: PersonExportDetails = {
				...person,
				roles: (rolesByPerson.get(person.documentId) ?? []).map((row) => {
					return {
						id: row.id,
						organisationalUnit: resolveReference(unitReferences, row.unitDocumentId),
						role: row.role,
						duration: toExportDuration(row.duration),
						description: row.description,
					};
				}),
				socialMedia: (socialMediaByPerson.get(person.documentId) ?? []).map((row) => {
					return { type: row.type, url: row.url, label: row.label };
				}),
			};

			return [person.documentId, details];
		}),
	);
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export interface ProjectExportDetails {
	documentId: string;
	slug: string;
	name: string;
	acronym: string | null;
	scope: string;
	duration: ExportDuration | null;
	funding: number | null;
	call: string | null;
	topic: string | null;
	summary: string | null;
	metadata: unknown;
	isPublished: boolean;
	hasDraftChanges: boolean;
	partners: Array<{
		id: string;
		organisationalUnit: OrganisationalUnitReference | { documentId: string };
		role: string;
		duration: ExportDuration | null;
	}>;
	socialMedia: Array<SocialMediaExport>;
}

export async function getProjectExportDetails(
	documentIds: ReadonlyArray<string>,
	database: Database | Transaction = db,
): Promise<Map<string, ProjectExportDetails>> {
	const ids = unique(documentIds);

	if (ids.length === 0) {
		return new Map();
	}

	const [projects, partners, socialMedia] = await Promise.all([
		database
			.select({
				documentId: schema.entities.id,
				slug: schema.entities.slug,
				name: schema.projects.name,
				acronym: schema.projects.acronym,
				scope: schema.projectScopes.scope,
				duration: schema.projects.duration,
				funding: schema.projects.funding,
				call: schema.projects.call,
				topic: schema.projects.topic,
				summary: schema.projects.summary,
				metadata: schema.projects.metadata,
				isPublished: sql<boolean>`${schema.documentLifecycle.publishedId} IS NOT NULL`,
				hasDraftChanges: schema.documentLifecycle.hasDraftChanges,
			})
			.from(schema.entities)
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entities.id),
			)
			.innerJoin(schema.projects, sql`${schema.projects.id} = ${latestVersionId}`)
			.innerJoin(schema.projectScopes, eq(schema.projectScopes.id, schema.projects.scopeId))
			.where(inArray(schema.entities.id, ids)),
		database
			.select({
				id: schema.projectsToOrganisationalUnits.id,
				projectDocumentId: schema.projectsToOrganisationalUnits.projectDocumentId,
				unitDocumentId: schema.projectsToOrganisationalUnits.unitDocumentId,
				role: schema.projectRoles.role,
				duration: schema.projectsToOrganisationalUnits.duration,
			})
			.from(schema.projectsToOrganisationalUnits)
			.innerJoin(
				schema.projectRoles,
				eq(schema.projectRoles.id, schema.projectsToOrganisationalUnits.roleId),
			)
			.where(inArray(schema.projectsToOrganisationalUnits.projectDocumentId, ids))
			.orderBy(schema.projectRoles.role, schema.projectsToOrganisationalUnits.id),
		database
			.select({ projectDocumentId: schema.entities.id, ...socialMediaColumns })
			.from(schema.entities)
			.innerJoin(
				schema.documentLifecycle,
				eq(schema.documentLifecycle.documentId, schema.entities.id),
			)
			.innerJoin(
				schema.projectsToSocialMedia,
				sql`${schema.projectsToSocialMedia.projectId} = ${latestVersionId}`,
			)
			.innerJoin(
				schema.socialMedia,
				eq(schema.socialMedia.id, schema.projectsToSocialMedia.socialMediaId),
			)
			.innerJoin(schema.socialMediaTypes, eq(schema.socialMediaTypes.id, schema.socialMedia.typeId))
			.where(inArray(schema.entities.id, ids))
			.orderBy(schema.projectsToSocialMedia.position),
	]);

	const unitReferences = await getOrganisationalUnitReferences(
		partners.map((row) => row.unitDocumentId),
		database,
	);
	const partnersByProject = groupBy(partners, (row) => row.projectDocumentId);
	const socialMediaByProject = groupBy(socialMedia, (row) => row.projectDocumentId);

	return new Map(
		projects.map((project) => {
			const details: ProjectExportDetails = {
				...project,
				duration: toExportDuration(project.duration),
				partners: (partnersByProject.get(project.documentId) ?? []).map((row) => {
					return {
						id: row.id,
						organisationalUnit: resolveReference(unitReferences, row.unitDocumentId),
						role: row.role,
						duration: toExportDuration(row.duration),
					};
				}),
				socialMedia: (socialMediaByProject.get(project.documentId) ?? []).map(toSocialMediaExport),
			};

			return [project.documentId, details];
		}),
	);
}

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------

export interface ServiceExportDetails {
	id: string;
	name: string;
	type: string;
	status: string;
	sshocMarketplaceId: string | null;
	comment: string | null;
	dariahBranding: boolean | null;
	monitoring: boolean | null;
	privateSupplier: boolean | null;
	serviceOwners: Array<OrganisationalUnitReference | { documentId: string }>;
	serviceProviders: Array<OrganisationalUnitReference | { documentId: string }>;
	socialMedia: Array<SocialMediaExport>;
}

export async function getServiceExportDetails(
	serviceIds: ReadonlyArray<string>,
	database: Database | Transaction = db,
): Promise<Map<string, ServiceExportDetails>> {
	const ids = unique(serviceIds);

	if (ids.length === 0) {
		return new Map();
	}

	const [services, unitRoles, socialMedia] = await Promise.all([
		database
			.select({
				id: schema.services.id,
				name: schema.services.name,
				type: schema.serviceTypes.type,
				status: schema.serviceStatuses.status,
				sshocMarketplaceId: schema.services.sshocMarketplaceId,
				comment: schema.services.comment,
				dariahBranding: schema.services.dariahBranding,
				monitoring: schema.services.monitoring,
				privateSupplier: schema.services.privateSupplier,
			})
			.from(schema.services)
			.innerJoin(schema.serviceTypes, eq(schema.serviceTypes.id, schema.services.typeId))
			.innerJoin(schema.serviceStatuses, eq(schema.serviceStatuses.id, schema.services.statusId))
			.where(inArray(schema.services.id, ids)),
		database
			.select({
				serviceId: schema.servicesToOrganisationalUnits.serviceId,
				unitDocumentId: schema.servicesToOrganisationalUnits.organisationalUnitDocumentId,
				role: schema.organisationalUnitServiceRoles.role,
			})
			.from(schema.servicesToOrganisationalUnits)
			.innerJoin(
				schema.organisationalUnitServiceRoles,
				eq(schema.organisationalUnitServiceRoles.id, schema.servicesToOrganisationalUnits.roleId),
			)
			.where(inArray(schema.servicesToOrganisationalUnits.serviceId, ids)),
		database
			.select({ serviceId: schema.servicesToSocialMedia.serviceId, ...socialMediaColumns })
			.from(schema.servicesToSocialMedia)
			.innerJoin(
				schema.socialMedia,
				eq(schema.socialMedia.id, schema.servicesToSocialMedia.socialMediaId),
			)
			.innerJoin(schema.socialMediaTypes, eq(schema.socialMediaTypes.id, schema.socialMedia.typeId))
			.where(inArray(schema.servicesToSocialMedia.serviceId, ids))
			.orderBy(schema.socialMedia.name),
	]);

	const unitReferences = await getOrganisationalUnitReferences(
		unitRoles.map((row) => row.unitDocumentId),
		database,
	);
	const unitRolesByService = groupBy(unitRoles, (row) => row.serviceId);
	const socialMediaByService = groupBy(socialMedia, (row) => row.serviceId);

	function getUnits(serviceId: string, role: schema.OrganisationalUnitServiceRole["role"]) {
		return (unitRolesByService.get(serviceId) ?? [])
			.filter((row) => row.role === role)
			.map((row) => resolveReference(unitReferences, row.unitDocumentId))
			.toSorted((a, b) => ("name" in a && "name" in b ? a.name.localeCompare(b.name) : 0));
	}

	return new Map(
		services.map((service) => {
			const details: ServiceExportDetails = {
				...service,
				serviceOwners: getUnits(service.id, "service_owner"),
				serviceProviders: getUnits(service.id, "service_provider"),
				socialMedia: (socialMediaByService.get(service.id) ?? []).map(toSocialMediaExport),
			};

			return [service.id, details];
		}),
	);
}

// ---------------------------------------------------------------------------
// Social media
// ---------------------------------------------------------------------------

export interface SocialMediaExportDetails extends SocialMediaExport {
	organisationalUnits: Array<OrganisationalUnitReference | { documentId: string }>;
	projects: Array<ProjectReference | { documentId: string }>;
	services: Array<ServiceReference>;
}

export async function getSocialMediaExportDetails(
	socialMediaIds: ReadonlyArray<string>,
	database: Database | Transaction = db,
): Promise<Map<string, SocialMediaExportDetails>> {
	const ids = unique(socialMediaIds);

	if (ids.length === 0) {
		return new Map();
	}

	// Units and projects link social media per version row; a link on either the draft or the
	// published version counts, reported once per document.
	const unitVersions = alias(schema.entityVersions, "unit_versions");
	const projectVersions = alias(schema.entityVersions, "project_versions");

	const [socialMedia, unitLinks, projectLinks, serviceLinks] = await Promise.all([
		database
			.select(socialMediaColumns)
			.from(schema.socialMedia)
			.innerJoin(schema.socialMediaTypes, eq(schema.socialMediaTypes.id, schema.socialMedia.typeId))
			.where(inArray(schema.socialMedia.id, ids)),
		database
			.selectDistinct({
				socialMediaId: schema.organisationalUnitsToSocialMedia.socialMediaId,
				documentId: unitVersions.entityId,
			})
			.from(schema.organisationalUnitsToSocialMedia)
			.innerJoin(
				unitVersions,
				eq(unitVersions.id, schema.organisationalUnitsToSocialMedia.organisationalUnitId),
			)
			.where(inArray(schema.organisationalUnitsToSocialMedia.socialMediaId, ids)),
		database
			.selectDistinct({
				socialMediaId: schema.projectsToSocialMedia.socialMediaId,
				documentId: projectVersions.entityId,
			})
			.from(schema.projectsToSocialMedia)
			.innerJoin(projectVersions, eq(projectVersions.id, schema.projectsToSocialMedia.projectId))
			.where(inArray(schema.projectsToSocialMedia.socialMediaId, ids)),
		database
			.select({
				socialMediaId: schema.servicesToSocialMedia.socialMediaId,
				serviceId: schema.servicesToSocialMedia.serviceId,
			})
			.from(schema.servicesToSocialMedia)
			.where(inArray(schema.servicesToSocialMedia.socialMediaId, ids)),
	]);

	const [unitReferences, projectReferences, services] = await Promise.all([
		getOrganisationalUnitReferences(
			unitLinks.map((row) => row.documentId),
			database,
		),
		getProjectReferences(
			projectLinks.map((row) => row.documentId),
			database,
		),
		getServiceReferences(
			serviceLinks.map((row) => row.serviceId),
			database,
		),
	]);

	const servicesById = new Map(services.map((service) => [service.id, service]));
	const unitLinksBySocialMedia = groupBy(unitLinks, (row) => row.socialMediaId);
	const projectLinksBySocialMedia = groupBy(projectLinks, (row) => row.socialMediaId);
	const serviceLinksBySocialMedia = groupBy(serviceLinks, (row) => row.socialMediaId);

	return new Map(
		socialMedia.map((item) => {
			const details: SocialMediaExportDetails = {
				...toSocialMediaExport(item),
				organisationalUnits: (unitLinksBySocialMedia.get(item.id) ?? []).map((row) =>
					resolveReference(unitReferences, row.documentId),
				),
				projects: (projectLinksBySocialMedia.get(item.id) ?? []).map((row) =>
					resolveReference(projectReferences, row.documentId),
				),
				services: (serviceLinksBySocialMedia.get(item.id) ?? []).flatMap((row) => {
					const service = servicesById.get(row.serviceId);
					return service != null ? [service] : [];
				}),
			};

			return [item.id, details];
		}),
	);
}
