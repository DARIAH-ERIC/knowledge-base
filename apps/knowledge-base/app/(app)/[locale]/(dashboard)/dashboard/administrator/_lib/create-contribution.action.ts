"use server";

import { assert, getFormDataValues } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { createActionStateError, createActionStateSuccess } from "@dariah-eric/next-lib/actions";
import { getExtracted, getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import * as v from "valibot";

import { CreateContributionActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/_lib/create-contribution.schema";
import {
	getAuditActor,
	getAuditSummaryFromFormData,
	recordAuditEvent,
} from "@/lib/audit/audit-log";
import { assertCan } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { isExclusionViolation } from "@/lib/db/errors";
import { and, eq, sql } from "@/lib/db/sql";
import { notifyRelationChange } from "@/lib/email/send-delegated-change-notification";
import { getIntlLanguage } from "@/lib/i18n/locales";
import { createServerAction } from "@/lib/server/create-server-action";
import { dispatchWebhook } from "@/lib/webhook/dispatch-webhook";

/** Uses createServerAction because the success response carries typed data. */
export const createContributionAction = createServerAction(
	{ access: "signed-in" },
	async function createContributionAction(state, formData, { user, realUser, isImpersonating }) {
		const locale = await getLocale();
		const t = await getExtracted();

		const result = await v.safeParseAsync(
			CreateContributionActionInputSchema,
			getFormDataValues(formData),
			{ lang: getIntlLanguage(locale) },
		);

		if (!result.success) {
			const errors = v.flatten<typeof CreateContributionActionInputSchema>(result.issues);
			return createActionStateError({
				message: errors.root ?? t("Invalid or missing fields."),
				validationErrors: errors.nested,
			});
		}

		const { personDocumentId, roleTypeId, organisationalUnitDocumentId, duration } = result.output;

		// Admins always pass; delegated callers (working-group chairs, national coordinators) may manage
		// people only on organisational units they are scoped to edit.
		assert(user != null);
		await assertCan(user, "update", {
			type: "organisational_unit",
			id: organisationalUnitDocumentId,
		});

		// The description is shown on the website without review and only matters for relations admins
		// curate (e.g. DCO members), so only admins may set it.
		const description = user.role === "admin" ? result.output.description : null;

		try {
			const returned = await db.transaction(async (tx) => {
				// Relations are document-level and do not require the edited entity to be published.
				// Resolve the org to its current version to validate the role/unit-type combination.
				const unit = await tx
					.select({
						unitType: schema.organisationalUnitTypes.type,
						slug: schema.entities.slug,
						allowedRelationId: schema.personRoleTypesToOrganisationalUnitTypesAllowedRelations.id,
					})
					.from(schema.organisationalUnits)
					.innerJoin(
						schema.documentLifecycle,
						sql`${schema.organisationalUnits.id} = COALESCE(${schema.documentLifecycle.publishedId}, ${schema.documentLifecycle.draftId})`,
					)
					.innerJoin(
						schema.organisationalUnitTypes,
						eq(schema.organisationalUnitTypes.id, schema.organisationalUnits.typeId),
					)
					.innerJoin(schema.entities, eq(schema.entities.id, schema.documentLifecycle.documentId))
					.leftJoin(
						schema.personRoleTypesToOrganisationalUnitTypesAllowedRelations,
						and(
							eq(
								schema.personRoleTypesToOrganisationalUnitTypesAllowedRelations.unitTypeId,
								schema.organisationalUnits.typeId,
							),
							eq(
								schema.personRoleTypesToOrganisationalUnitTypesAllowedRelations.roleTypeId,
								roleTypeId,
							),
						),
					)
					.where(eq(schema.documentLifecycle.documentId, organisationalUnitDocumentId))
					.limit(1)
					.then((rows) => rows[0] ?? null);

				if (unit?.allowedRelationId == null) {
					return { error: "role-not-allowed" as const };
				}

				const personEntity = await tx
					.select({ slug: schema.entities.slug })
					.from(schema.entities)
					.where(eq(schema.entities.id, personDocumentId))
					.limit(1)
					.then((rows) => rows[0] ?? null);

				const row = await tx
					.insert(schema.personsToOrganisationalUnits)
					.values({
						personDocumentId,
						organisationalUnitDocumentId,
						roleTypeId,
						duration,
						description,
					})
					.returning({ id: schema.personsToOrganisationalUnits.id })
					.then((rows) => rows[0]!);

				await recordAuditEvent(tx, {
					...getAuditActor({ user, realUser, isImpersonating }),
					action: "create",
					subjectType: "contributions",
					subjectId: row.id,
					summary: getAuditSummaryFromFormData(formData),
				});

				return {
					row,
					targetUnitType: unit.unitType,
					organisationalUnitSlug: unit.slug,
					personSlug: personEntity?.slug,
				};
			});

			if ("error" in returned) {
				return createActionStateError({
					message: t("The selected role is not allowed for this organisation."),
					validationErrors: {
						organisationalUnitDocumentId: t(
							"The selected role is not allowed for this organisation.",
						),
					},
				});
			}

			revalidatePath("/[locale]/dashboard/administrator", "layout");
			await dispatchWebhook({ tags: ["persons"] });
			// Best-effort, after the response: tell the office about changes coordinators make.
			after(() =>
				notifyRelationChange({
					kind: "person",
					relationId: returned.row.id,
					change: "added",
					user,
					realUser,
					locale,
				}),
			);

			return createActionStateSuccess({
				data: {
					id: returned.row.id,
					durationStart: duration.start.toISOString(),
					durationEnd: duration.end?.toISOString() ?? null,
					description,
					targetUnitType: returned.targetUnitType,
					organisationalUnitSlug: returned.organisationalUnitSlug,
					personSlug: returned.personSlug,
				},
			});
		} catch (error) {
			// A person may hold the same role at the same org over several non-overlapping periods; the
			// duration-overlap rule is enforced by a GiST exclusion constraint. Translate its violation
			// rather than mirroring the rule here, so the database stays the single source of truth.
			if (
				isExclusionViolation(error, "persons_to_organisational_units_person_org_role_no_overlap")
			) {
				return createActionStateError({
					message: t(
						"This person already holds this role at this organisation during an overlapping period.",
					),
				});
			}
			throw error;
		}
	},
);
