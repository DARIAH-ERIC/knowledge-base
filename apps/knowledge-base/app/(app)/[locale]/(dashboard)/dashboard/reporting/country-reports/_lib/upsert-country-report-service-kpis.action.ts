"use server";

import * as schema from "@dariah-eric/database/schema";
import { serviceKpiCategoryEnum } from "@dariah-eric/database/schema";
import { createActionStateError } from "@dariah-eric/next-lib/actions";
import { getExtracted } from "next-intl/server";
import * as v from "valibot";

import {
	getResourceIntensiveServiceIds,
	maxResourceIntensiveServices,
} from "@/app/(app)/[locale]/(dashboard)/dashboard/reporting/country-reports/_lib/resource-intensive-services";
import { assertCan, assertReportEditable, assertReportStillEditable } from "@/lib/auth/permissions";
import { countryReportRevalidatePaths } from "@/lib/data/reporting-urls";
import { db } from "@/lib/db";
import { and, eq, inArray } from "@/lib/db/sql";
import { createMutationAction } from "@/lib/server/create-mutation-action";

const UpsertCountryReportServiceKpisSchema = v.object({
	id: v.pipe(v.string(), v.uuid()),
	kpis: v.optional(
		v.record(
			v.string(),
			v.record(
				v.picklist(serviceKpiCategoryEnum),
				v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(0)),
			),
		),
	),
	/** Service ids the reporter marked as important; unticked checkboxes are not submitted. */
	important: v.optional(v.record(v.string(), v.literal("on"))),
});

type ServiceMembership = Awaited<ReturnType<typeof findServiceMemberships>>[number];

function findServiceMemberships(executor: Pick<typeof db, "query">, countryReportId: string) {
	return executor.query.countryReportServices.findMany({
		where: { countryReportId },
		columns: { serviceId: true },
		with: { service: { columns: {}, with: { type: { columns: { type: true } } } } },
	});
}

function toResourceIntensiveCandidates(memberships: Array<ServiceMembership>) {
	return memberships.map((membership) => {
		return { serviceId: membership.serviceId, isCore: membership.service.type.type === "core" };
	});
}

/**
 * Saves the per-service KPI values and "important" (resource-intensive) marks for a country report.
 * Replace-set semantics scoped to the country's services (resolved via its consortium): a
 * removed/blanked metric is dropped from the form data, so re-writing the set is what clears it,
 * and a forged `serviceId` outside the country's services is ignored. At most
 * `maxResourceIntensiveServices` services may be marked; a save with more is rejected.
 */
export const upsertCountryReportServiceKpisAction = createMutationAction({
	schema: UpsertCountryReportServiceKpisSchema,
	access: "signed-in",
	audit: { action: "update", subjectType: "country_reports" },
	revalidate: countryReportRevalidatePaths,

	async preCheck({ input, ctx }) {
		await assertCan(ctx.user, "update", { type: "country_report", id: input.id });
		await assertReportEditable(ctx.user, { type: "country_report", id: input.id });

		const memberships = await findServiceMemberships(db, input.id);
		const marked = getResourceIntensiveServiceIds(
			toResourceIntensiveCandidates(memberships),
			input.important,
		);
		if (marked.size > maxResourceIntensiveServices) {
			const t = await getExtracted();
			return createActionStateError({
				message: t("Mark at most {count} services as resource-intensive.", {
					count: String(maxResourceIntensiveServices),
				}),
			});
		}

		return undefined;
	},

	async mutate(tx, input, ctx) {
		await assertReportStillEditable(tx, ctx.user, { type: "country_report", id: input.id });

		const t = await getExtracted();

		const memberships = await findServiceMemberships(tx, input.id);
		const allowedServiceIds = new Set(memberships.map((membership) => membership.serviceId));

		const rows = Object.entries(input.kpis ?? {}).flatMap(([serviceId, kpiValues]) => {
			if (!allowedServiceIds.has(serviceId)) {
				return [];
			}
			return Object.entries(kpiValues).map(([kpi, value]) => {
				return {
					countryReportId: input.id,
					serviceId,
					kpi: kpi as (typeof serviceKpiCategoryEnum)[number],
					value,
				};
			});
		});

		if (allowedServiceIds.size > 0) {
			await tx
				.delete(schema.countryReportServiceKpis)
				.where(
					and(
						eq(schema.countryReportServiceKpis.countryReportId, input.id),
						inArray(schema.countryReportServiceKpis.serviceId, [...allowedServiceIds]),
					),
				);

			if (rows.length > 0) {
				await tx.insert(schema.countryReportServiceKpis).values(rows);
			}

			const importantServiceIds = getResourceIntensiveServiceIds(
				toResourceIntensiveCandidates(memberships),
				input.important,
			);
			const otherServiceIds = [...allowedServiceIds].filter((id) => !importantServiceIds.has(id));
			for (const [isImportant, serviceIds] of [
				[true, [...importantServiceIds]],
				[false, otherServiceIds],
			] as const) {
				if (serviceIds.length > 0) {
					await tx
						.update(schema.countryReportServices)
						.set({ isImportant })
						.where(
							and(
								eq(schema.countryReportServices.countryReportId, input.id),
								inArray(schema.countryReportServices.serviceId, serviceIds),
							),
						);
				}
			}
		}

		return { subjectId: input.id, successMessage: t("Saved.") };
	},
});
