import type { User } from "@dariah-eric/auth";
import { isCurrentDuration } from "@dariah-eric/database/duration";
import * as schema from "@dariah-eric/database/schema";
import { getLocale } from "next-intl/server";

import { jointResearchCommitteeSlug } from "@/lib/data/governance-body-slugs";
import { type ReportResource, lockReport } from "@/lib/data/report-lock";
import { type Database, type Transaction, db } from "@/lib/db";
import { and, eq, inArray, sql } from "@/lib/db/sql";
import { redirect } from "@/lib/navigation/navigation";
import { UserFacingError } from "@/lib/user-facing-error";

/**
 * Read executor for permission checks. Defaults to the shared `db`; tests pass a (rolled-back)
 * transaction so seeded org units / relations are visible to the same checks the app runs.
 */
export type Executor = Database | Transaction;

export type Action = "read" | "create" | "update" | "delete" | "confirm";

export type Resource =
	| { type: "organisational_unit"; id: string }
	| { type: "country_report"; id: string }
	| { type: "working_group_report"; id: string }
	| { type: "social_media"; id: string };

/**
 * The roles behind each permission. Exported so that lists of what a user can open (report lists,
 * dashboard search) select by the same roles as the checks here, and never show a link `can()`
 * denies.
 */
export const chairRoles = ["is_chair_of", "is_vice_chair_of"] as const;
export const memberRoles = ["is_member_of"] as const;
export const coordinatorRoles = ["national_coordinator", "national_coordinator_deputy"] as const;
const coordinationStaffRoles = ["national_coordination_staff"] as const;
const representativeRoles = ["national_representative", "national_representative_deputy"] as const;
export const countryReadRoles = [
	...coordinatorRoles,
	...coordinationStaffRoles,
	...representativeRoles,
] as const;

async function getOrganisationalUnitPermissionTarget(executor: Executor, documentId: string) {
	const unit = await executor
		.select({ type: schema.organisationalUnitTypes.type })
		.from(schema.documentLifecycle)
		.innerJoin(
			schema.organisationalUnits,
			sql`${schema.organisationalUnits.id} = COALESCE(${schema.documentLifecycle.draftId}, ${schema.documentLifecycle.publishedId})`,
		)
		.innerJoin(
			schema.organisationalUnitTypes,
			eq(schema.organisationalUnitTypes.id, schema.organisationalUnits.typeId),
		)
		.where(eq(schema.documentLifecycle.documentId, documentId))
		.limit(1)
		.then((rows) => rows[0] ?? null);

	if (unit?.type !== "national_consortium") {
		return unit == null ? null : { documentId, type: unit.type };
	}

	const country = await executor
		.select({ documentId: schema.organisationalUnitsRelations.relatedUnitDocumentId })
		.from(schema.organisationalUnitsRelations)
		.innerJoin(
			schema.organisationalUnitStatus,
			eq(schema.organisationalUnitStatus.id, schema.organisationalUnitsRelations.status),
		)
		.where(
			and(
				eq(schema.organisationalUnitsRelations.unitDocumentId, documentId),
				eq(schema.organisationalUnitStatus.status, "is_national_consortium_of"),
				isCurrentDuration(schema.organisationalUnitsRelations.duration),
			),
		)
		.limit(1)
		.then((rows) => rows[0] ?? null);

	return country == null ? null : { documentId: country.documentId, type: "country" as const };
}

async function hasActiveRelation(
	executor: Executor,
	personDocumentId: string,
	orgUnitDocumentId: string,
	roleTypes: ReadonlyArray<(typeof schema.personRoleTypesEnum)[number]>,
): Promise<boolean> {
	// The user's person actor and the report's org-unit target are both document ids now, matching the
	// relation table directly.
	const rows = await executor
		.select({ id: schema.personsToOrganisationalUnits.id })
		.from(schema.personsToOrganisationalUnits)
		.innerJoin(
			schema.personRoleTypes,
			eq(schema.personRoleTypes.id, schema.personsToOrganisationalUnits.roleTypeId),
		)
		.where(
			and(
				eq(schema.personsToOrganisationalUnits.personDocumentId, personDocumentId),
				eq(schema.personsToOrganisationalUnits.organisationalUnitDocumentId, orgUnitDocumentId),
				inArray(schema.personRoleTypes.type, roleTypes),
				isCurrentDuration(schema.personsToOrganisationalUnits.duration),
			),
		)
		.limit(1);

	return rows.length > 0;
}

/**
 * Whether the user's person currently chairs or is a member of the Joint Research Committee (JRC).
 * The JRC is the `governance_body` with the JRC slug: both are checked, so a unit of another type
 * that happens to carry the slug grants nothing.
 */
export async function isActiveJrcMember(user: User, executor: Executor = db): Promise<boolean> {
	if (user.personDocumentId == null) {
		return false;
	}

	const rows = await executor
		.select({ id: schema.personsToOrganisationalUnits.id })
		.from(schema.personsToOrganisationalUnits)
		.innerJoin(
			schema.personRoleTypes,
			eq(schema.personRoleTypes.id, schema.personsToOrganisationalUnits.roleTypeId),
		)
		.innerJoin(
			schema.entities,
			eq(schema.entities.id, schema.personsToOrganisationalUnits.organisationalUnitDocumentId),
		)
		.innerJoin(
			schema.documentLifecycle,
			eq(schema.documentLifecycle.documentId, schema.entities.id),
		)
		.innerJoin(
			schema.organisationalUnits,
			sql`${schema.organisationalUnits.id} = COALESCE(${schema.documentLifecycle.draftId}, ${schema.documentLifecycle.publishedId})`,
		)
		.innerJoin(
			schema.organisationalUnitTypes,
			eq(schema.organisationalUnitTypes.id, schema.organisationalUnits.typeId),
		)
		.where(
			and(
				eq(schema.personsToOrganisationalUnits.personDocumentId, user.personDocumentId),
				eq(schema.entities.slug, jointResearchCommitteeSlug),
				eq(schema.organisationalUnitTypes.type, "governance_body"),
				inArray(schema.personRoleTypes.type, [...chairRoles, ...memberRoles]),
				isCurrentDuration(schema.personsToOrganisationalUnits.duration),
			),
		)
		.limit(1);

	return rows.length > 0;
}

/**
 * Whether the user may read every working group's reports, current and past, regardless of their
 * own working group roles: admins, and the JRC, which oversees working group activities. Read only:
 * editing and confirming stay with the working group's own chairs and members.
 */
export async function canReadAllWorkingGroupReports(
	user: User,
	executor: Executor = db,
): Promise<boolean> {
	if (user.role === "admin") {
		return true;
	}

	return isActiveJrcMember(user, executor);
}

/**
 * Dashboard-wide capabilities that are not tied to a specific organisational unit, so the
 * navigation can offer the matching entry points.
 */
export interface DashboardCapabilities {
	canReadAllWorkingGroupReports: boolean;
}

export async function getDashboardCapabilities(user: User): Promise<DashboardCapabilities> {
	return {
		canReadAllWorkingGroupReports: await canReadAllWorkingGroupReports(user),
	};
}

/**
 * Whether the user may edit a country the institution is located in. Any `is_located_in` row
 * counts, current or not, matching `getEricInstitutionsForCountry`: every institution a country's
 * Institutions tab lists is one its coordinators can manage.
 */
export async function canEditSomeCountryOfInstitution(
	user: User,
	institutionDocumentId: string,
	executor: Executor = db,
): Promise<boolean> {
	const countries = await executor
		.select({ documentId: schema.organisationalUnitsRelations.relatedUnitDocumentId })
		.from(schema.organisationalUnitsRelations)
		.innerJoin(
			schema.organisationalUnitStatus,
			eq(schema.organisationalUnitStatus.id, schema.organisationalUnitsRelations.status),
		)
		.where(
			and(
				eq(schema.organisationalUnitsRelations.unitDocumentId, institutionDocumentId),
				eq(schema.organisationalUnitStatus.status, "is_located_in"),
			),
		);

	return (
		await Promise.all(
			countries.map((country) =>
				can(user, "update", { type: "organisational_unit", id: country.documentId }, executor),
			),
		)
	).some(Boolean);
}

/**
 * Whether the user may create social media records: admins, national coordinators and working group
 * chairs, i.e. everyone who can edit a unit such a record can be linked to.
 */
export async function canCreateSocialMedia(user: User, executor: Executor = db): Promise<boolean> {
	if (user.role === "admin") {
		return true;
	}
	if (user.personDocumentId == null) {
		return false;
	}

	const units = await executor
		.selectDistinct({
			documentId: schema.personsToOrganisationalUnits.organisationalUnitDocumentId,
		})
		.from(schema.personsToOrganisationalUnits)
		.innerJoin(
			schema.personRoleTypes,
			eq(schema.personRoleTypes.id, schema.personsToOrganisationalUnits.roleTypeId),
		)
		.where(
			and(
				eq(schema.personsToOrganisationalUnits.personDocumentId, user.personDocumentId),
				inArray(schema.personRoleTypes.type, [...coordinatorRoles, ...chairRoles]),
				isCurrentDuration(schema.personsToOrganisationalUnits.duration),
			),
		);

	return (
		await Promise.all(
			units.map((unit) =>
				can(user, "update", { type: "organisational_unit", id: unit.documentId }, executor),
			),
		)
	).some(Boolean);
}

/**
 * Whether everything which uses a social media record is something the user may edit. Records are
 * shared, so linking one to an own unit must not be enough to change it for everyone else who uses
 * it. Links of every version count, drafts included, and so do reports. A record nothing links to
 * belongs to nobody, and is left to admins, as are those of projects and services.
 */
async function canEditEverythingLinkedToSocialMedia(
	user: User,
	socialMediaId: string,
	executor: Executor,
): Promise<boolean> {
	const [units, projects, services, countryReports, countryReportKpis, workingGroupReports] =
		await Promise.all([
			executor
				.selectDistinct({
					documentId: schema.entityVersions.entityId,
					type: schema.organisationalUnitTypes.type,
				})
				.from(schema.organisationalUnitsToSocialMedia)
				.innerJoin(
					schema.organisationalUnits,
					eq(
						schema.organisationalUnits.id,
						schema.organisationalUnitsToSocialMedia.organisationalUnitId,
					),
				)
				.innerJoin(
					schema.organisationalUnitTypes,
					eq(schema.organisationalUnitTypes.id, schema.organisationalUnits.typeId),
				)
				.innerJoin(
					schema.entityVersions,
					eq(schema.entityVersions.id, schema.organisationalUnits.id),
				)
				.where(eq(schema.organisationalUnitsToSocialMedia.socialMediaId, socialMediaId)),
			executor
				.select({ id: schema.projectsToSocialMedia.id })
				.from(schema.projectsToSocialMedia)
				.where(eq(schema.projectsToSocialMedia.socialMediaId, socialMediaId))
				.limit(1),
			executor
				.select({ socialMediaId: schema.servicesToSocialMedia.socialMediaId })
				.from(schema.servicesToSocialMedia)
				.where(eq(schema.servicesToSocialMedia.socialMediaId, socialMediaId))
				.limit(1),
			executor
				.selectDistinct({ documentId: schema.countryReports.countryDocumentId })
				.from(schema.countryReportSocialMedia)
				.innerJoin(
					schema.countryReports,
					eq(schema.countryReports.id, schema.countryReportSocialMedia.countryReportId),
				)
				.where(eq(schema.countryReportSocialMedia.socialMediaId, socialMediaId)),
			executor
				.selectDistinct({ documentId: schema.countryReports.countryDocumentId })
				.from(schema.countryReportSocialMediaKpis)
				.innerJoin(
					schema.countryReports,
					eq(schema.countryReports.id, schema.countryReportSocialMediaKpis.countryReportId),
				)
				.where(eq(schema.countryReportSocialMediaKpis.socialMediaId, socialMediaId)),
			executor
				.selectDistinct({ documentId: schema.workingGroupReports.workingGroupDocumentId })
				.from(schema.workingGroupReportSocialMedia)
				.innerJoin(
					schema.workingGroupReports,
					eq(
						schema.workingGroupReports.id,
						schema.workingGroupReportSocialMedia.workingGroupReportId,
					),
				)
				.where(eq(schema.workingGroupReportSocialMedia.socialMediaId, socialMediaId)),
		]);

	if (units.length === 0 || projects.length > 0 || services.length > 0) {
		return false;
	}

	const reportingDocumentIds = new Set(
		[...countryReports, ...countryReportKpis, ...workingGroupReports].map((row) => row.documentId),
	);

	const checks = await Promise.all([
		...units.map((unit) =>
			unit.type === "institution"
				? canEditSomeCountryOfInstitution(user, unit.documentId, executor)
				: can(user, "update", { type: "organisational_unit", id: unit.documentId }, executor),
		),
		...[...reportingDocumentIds].map((id) =>
			can(user, "update", { type: "organisational_unit", id }, executor),
		),
	]);

	return checks.every(Boolean);
}

export async function can(
	user: User,
	action: Action,
	resource: Resource,
	executor: Executor = db,
): Promise<boolean> {
	if (user.role === "admin") {
		return true;
	}

	if (resource.type === "organisational_unit") {
		if (action !== "read" && action !== "update") {
			return false;
		}

		const target = await getOrganisationalUnitPermissionTarget(executor, resource.id);
		if (target == null) {
			return false;
		}

		if (target.type === "country") {
			if (action === "read" && user.organisationalUnitDocumentId === target.documentId) {
				return true;
			}
			if (user.personDocumentId == null) {
				return false;
			}
			return hasActiveRelation(
				executor,
				user.personDocumentId,
				target.documentId,
				action === "update" ? coordinatorRoles : countryReadRoles,
			);
		}

		if (target.type !== "working_group") {
			return false;
		}
		if (user.personDocumentId == null) {
			return false;
		}
		return hasActiveRelation(
			executor,
			user.personDocumentId,
			resource.id,
			action === "update" ? chairRoles : [...chairRoles, ...memberRoles],
		);
	}

	if (resource.type === "social_media") {
		if (action !== "update" && action !== "delete") {
			return false;
		}

		return canEditEverythingLinkedToSocialMedia(user, resource.id, executor);
	}

	if (resource.type === "working_group_report") {
		if (action !== "read" && action !== "update" && action !== "confirm") {
			return false;
		}
		if (user.personDocumentId == null) {
			return false;
		}

		const report = await executor.query.workingGroupReports.findFirst({
			where: { id: resource.id },
			columns: { workingGroupDocumentId: true },
		});
		if (report == null) {
			return false;
		}

		if (action === "confirm") {
			return hasActiveRelation(
				executor,
				user.personDocumentId,
				report.workingGroupDocumentId,
				chairRoles,
			);
		}

		if (
			await hasActiveRelation(executor, user.personDocumentId, report.workingGroupDocumentId, [
				...chairRoles,
				...memberRoles,
			])
		) {
			return true;
		}

		return action === "read" && canReadAllWorkingGroupReports(user, executor);
	}

	// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
	if (resource.type === "country_report") {
		if (action !== "read" && action !== "update" && action !== "confirm") {
			return false;
		}

		const report = await executor.query.countryReports.findFirst({
			where: { id: resource.id },
			columns: { countryDocumentId: true },
		});
		if (report == null) {
			return false;
		}

		if (
			(action === "read" || action === "update") &&
			user.organisationalUnitDocumentId === report.countryDocumentId
		) {
			// Both the user's country actor and the report's country are document ids.
			return true;
		}

		if (user.personDocumentId == null) {
			return false;
		}

		if (action === "confirm") {
			return hasActiveRelation(
				executor,
				user.personDocumentId,
				report.countryDocumentId,
				coordinatorRoles,
			);
		}

		// `national_coordination_staff` may read and edit country reports, but not confirm them.
		return (
			(await hasActiveRelation(
				executor,
				user.personDocumentId,
				report.countryDocumentId,
				coordinatorRoles,
			)) ||
			(await hasActiveRelation(
				executor,
				user.personDocumentId,
				report.countryDocumentId,
				coordinationStaffRoles,
			)) ||
			hasActiveRelation(
				executor,
				user.personDocumentId,
				report.countryDocumentId,
				representativeRoles,
			)
		);
	}

	return false;
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export async function assertCan(
	user: User,
	action: Action,
	resource: Resource,
	executor: Executor = db,
) {
	const allowed = await can(user, action, resource, executor);

	if (!allowed) {
		const locale = await getLocale();
		redirect({ href: "/dashboard", locale });
	}
}

export async function assertCanCreateSocialMedia(user: User): Promise<void> {
	if (!(await canCreateSocialMedia(user))) {
		const locale = await getLocale();
		redirect({ href: "/dashboard", locale });
	}
}

/**
 * Whether a report's _content_ may be edited right now. Distinct from `can(update)` (who may edit):
 * reporters and NCs may only edit while the report is a `draft` and its campaign is `open`; once it
 * is submitted/accepted (or the campaign closes) editing is frozen. Admins may always edit.
 */
export async function isReportEditable(user: User, resource: ReportResource): Promise<boolean> {
	if (user.role === "admin") {
		return true;
	}

	const report =
		resource.type === "country_report"
			? await db.query.countryReports.findFirst({
					where: { id: resource.id },
					columns: { status: true },
					with: { campaign: { columns: { status: true } } },
				})
			: await db.query.workingGroupReports.findFirst({
					where: { id: resource.id },
					columns: { status: true },
					with: { campaign: { columns: { status: true } } },
				});

	return report?.status === "draft" && report.campaign.status === "open";
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export async function assertReportEditable(user: User, resource: ReportResource) {
	if (!(await isReportEditable(user, resource))) {
		const locale = await getLocale();
		redirect({ href: "/dashboard", locale });
	}
}

/**
 * Repeats the check of {@link assertReportEditable} inside the transaction of a mutation, and keeps
 * the report and its campaign locked until it is committed. Without it, an edit could still be
 * written after the report was submitted or the campaign closed.
 */
export async function assertReportStillEditable(
	tx: Transaction,
	user: User,
	resource: ReportResource,
): Promise<void> {
	if (user.role === "admin") {
		return;
	}

	const report = await lockReport(tx, resource);

	if (report?.status !== "draft" || report.campaignStatus !== "open") {
		throw new UserFacingError("report-not-editable");
	}
}
