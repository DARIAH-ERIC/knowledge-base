"use server";

import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { createActionStateError } from "@dariah-eric/next-lib/actions";
import { getExtracted } from "next-intl/server";
import { forbidden } from "next/navigation";
import * as v from "valibot";

import {
	countryReportRevalidatePaths,
	getCountryReportEditHrefById,
} from "@/lib/data/reporting-urls";
import { db } from "@/lib/db";
import { and, eq } from "@/lib/db/sql";
import { createMutationAction } from "@/lib/server/create-mutation-action";
import { UserFacingError } from "@/lib/user-facing-error";

const InputSchema = v.object({ id: v.pipe(v.string(), v.uuid()) });

export const confirmCountryReportAction = createMutationAction<
	typeof InputSchema,
	{ href: string }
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
		// Accepting a submitted report is admin-only.
		if (ctx.user.role !== "admin") {
			forbidden();
		}

		const report = await db.query.countryReports.findFirst({
			where: { id: input.id },
			columns: { status: true },
		});
		// Only a submitted report can be accepted.
		if (report?.status !== "submitted") {
			const t = await getExtracted();
			return createActionStateError({
				message: t("Only a submitted report can be accepted. Refresh the page and try again."),
			});
		}
		return undefined;
	},

	async mutate(tx, input) {
		// The status is part of the condition, because it may have changed since `preCheck` ran.
		const [accepted] = await tx
			.update(schema.countryReports)
			.set({ status: "accepted" })
			.where(
				and(eq(schema.countryReports.id, input.id), eq(schema.countryReports.status, "submitted")),
			)
			.returning({ id: schema.countryReports.id });
		if (accepted == null) {
			throw new UserFacingError("report-not-acceptable");
		}

		return {
			subjectId: input.id,
			auditSummary: { status: "accepted" },
			successData: { href: await getCountryReportEditHrefById(input.id, "confirm", tx) },
		};
	},
});
