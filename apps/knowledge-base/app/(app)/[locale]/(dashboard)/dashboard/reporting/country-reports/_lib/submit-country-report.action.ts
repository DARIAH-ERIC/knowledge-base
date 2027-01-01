"use server";

import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { createActionStateError } from "@dariah-eric/next-lib/actions";
import { getExtracted } from "next-intl/server";
import * as v from "valibot";

import { assertCan } from "@/lib/auth/permissions";
import { lockReport } from "@/lib/data/report-lock";
import {
	countryReportRevalidatePaths,
	getCountryReportEditHrefById,
} from "@/lib/data/reporting-urls";
import { db } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { sendReportSubmittedNotification } from "@/lib/email/send-report-submitted-notification";
import { createMutationAction } from "@/lib/server/create-mutation-action";
import { UserFacingError } from "@/lib/user-facing-error";

const InputSchema = v.object({ id: v.pipe(v.string(), v.uuid()) });

export const submitCountryReportAction = createMutationAction<
	typeof InputSchema,
	{ href: string; name: string | null; year: number | null }
>({
	schema: InputSchema,
	access: "signed-in",
	audit: { action: "update", subjectType: "country_reports" },
	revalidate: countryReportRevalidatePaths,
	redirect: ({ result }) => {
		assert(result.successData, "Missing redirect target.");
		return result.successData.href;
	},

	async preCheck({ input, ctx }) {
		// Submitting is reserved for the confirm role (national coordinators / admins), not plain reporters.
		await assertCan(ctx.user, "confirm", { type: "country_report", id: input.id });

		const report = await db.query.countryReports.findFirst({
			where: { id: input.id },
			columns: { status: true },
			with: { campaign: { columns: { status: true } } },
		});
		// Only a draft report in an open campaign can be submitted (no re-submit; accepted is terminal).
		if (report?.status !== "draft" || report.campaign.status !== "open") {
			const t = await getExtracted();
			return createActionStateError({
				message: t(
					"Only a draft report in an open campaign can be submitted. Refresh the page and try again.",
				),
			});
		}
		return undefined;
	},

	async mutate(tx, input) {
		// Checked again under a lock: the report may have been submitted, or its campaign closed, since
		// `preCheck` ran.
		const locked = await lockReport(tx, { type: "country_report", id: input.id });
		if (locked?.status !== "draft" || locked.campaignStatus !== "open") {
			throw new UserFacingError("report-not-submittable");
		}

		const report = await tx.query.countryReports.findFirst({
			where: { id: input.id },
			columns: { id: true },
			with: {
				campaign: { columns: { year: true } },
				country: { columns: { name: true } },
			},
		});

		await tx
			.update(schema.countryReports)
			.set({ status: "submitted" })
			.where(eq(schema.countryReports.id, input.id));

		return {
			subjectId: input.id,
			auditSummary: { status: "submitted" },
			successData: {
				href: await getCountryReportEditHrefById(input.id, "confirm", tx),
				name: report?.country?.name ?? null,
				year: report?.campaign.year ?? null,
			},
		};
	},

	// Best-effort notification after commit, so a slow/failing mail server can not delay or block the
	// submission, whose outcome does not depend on the email being delivered.
	async postCommit({ result, ctx }) {
		const data = result.successData;
		if (data?.year == null) {
			return;
		}
		await sendReportSubmittedNotification({
			type: "country_report",
			name: data.name,
			year: data.year,
			href: data.href,
			locale: ctx.locale,
			submittedBy: { name: ctx.user.name, email: ctx.user.email },
		});
	},
});
