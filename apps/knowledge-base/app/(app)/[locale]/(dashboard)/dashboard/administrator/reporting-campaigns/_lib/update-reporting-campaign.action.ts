"use server";

import * as schema from "@dariah-eric/database/schema";
import { createActionStateError } from "@dariah-eric/next-lib/actions";
import { getExtracted } from "next-intl/server";

import { checkCampaignYearEditable } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/campaign-readiness";
import { UpdateReportingCampaignActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/update-reporting-campaign.schema";
import { db } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { createMutationAction } from "@/lib/server/create-mutation-action";

export const updateReportingCampaignAction = createMutationAction({
	schema: UpdateReportingCampaignActionInputSchema,
	access: "admin",
	audit: { action: "update", subjectType: "reporting_campaigns" },
	revalidate: "/[locale]/dashboard/administrator/reporting-campaigns",
	redirect: "/dashboard/administrator/reporting-campaigns",

	async preCheck({ input }) {
		const notEditable = await checkCampaignYearEditable(input.id);
		if (notEditable != null) {
			return notEditable;
		}

		const t = await getExtracted();
		const existing = await db.query.reportingCampaigns.findFirst({
			where: { year: input.year },
			columns: { id: true },
		});

		if (existing != null && existing.id !== input.id) {
			return createActionStateError({
				message: t("A campaign for this year already exists."),
				validationErrors: {
					year: [t("A campaign for this year already exists.")],
				},
			});
		}

		return undefined;
	},

	async mutate(tx, input) {
		await tx
			.update(schema.reportingCampaigns)
			// Status changes go through the launch and close actions, which have their own checks.
			.set({ year: input.year })
			.where(eq(schema.reportingCampaigns.id, input.id));

		return { subjectId: input.id };
	},
});
