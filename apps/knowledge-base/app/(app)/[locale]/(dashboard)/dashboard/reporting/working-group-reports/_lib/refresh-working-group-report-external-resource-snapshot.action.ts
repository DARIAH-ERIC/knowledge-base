"use server";

import { getExtracted } from "next-intl/server";

import { RefreshWorkingGroupReportExternalResourceSnapshotActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/reporting/working-group-reports/_lib/refresh-working-group-report-external-resource-snapshot.schema";
import { assertCan, assertReportEditable, assertReportStillEditable } from "@/lib/auth/permissions";
import {
	type ReportExternalResourceSnapshotSection,
	refreshWorkingGroupExternalResourceSnapshot,
} from "@/lib/data/report-marketplace-resources";
import { workingGroupReportRevalidatePaths } from "@/lib/data/reporting-urls";
import { createMutationAction } from "@/lib/server/create-mutation-action";

/** Binds `t` here rather than taking it, so the i18n extractor sees the `t(...)` calls. */
async function getSuccessMessage(section: ReportExternalResourceSnapshotSection): Promise<string> {
	const t = await getExtracted();

	switch (section) {
		case "working_group_sshoc_resources": {
			return t("SSHOC resources snapshot refreshed.");
		}
		case "working_group_zotero_publications": {
			return t("Zotero publications snapshot refreshed.");
		}
		case "country_sshoc_resources":
		case "country_zotero_publications": {
			return t("External resources snapshot refreshed.");
		}
	}

	return t("External resources snapshot refreshed.");
}

export const refreshWorkingGroupReportExternalResourceSnapshotAction = createMutationAction({
	schema: RefreshWorkingGroupReportExternalResourceSnapshotActionInputSchema,
	access: "signed-in",
	audit: { action: "update", subjectType: "working_group_reports" },
	revalidate: workingGroupReportRevalidatePaths,

	async preCheck({ input, ctx }) {
		await assertCan(ctx.user, "update", {
			type: "working_group_report",
			id: input.workingGroupReportId,
		});
		await assertReportEditable(ctx.user, {
			type: "working_group_report",
			id: input.workingGroupReportId,
		});
		return undefined;
	},

	async mutate(tx, input, ctx) {
		await refreshWorkingGroupExternalResourceSnapshot(tx, {
			capturedByUserId: ctx.user.id,
			section: input.section,
			workingGroupReportId: input.workingGroupReportId,
		});

		// Last, so that the report is not locked during the search requests. Throwing rolls back the refresh.
		await assertReportStillEditable(tx, ctx.user, {
			type: "working_group_report",
			id: input.workingGroupReportId,
		});

		return {
			subjectId: input.workingGroupReportId,
			successMessage: await getSuccessMessage(input.section),
		};
	},
});
