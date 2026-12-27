"use server";

import { assert, getFormDataValues } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { createActionStateError, createActionStateSuccess } from "@dariah-eric/next-lib/actions";
import { getExtracted, getLocale } from "next-intl/server";
import * as v from "valibot";

import { CreateSocialMediaSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/_lib/create-social-media.schema";
import { getAuditSummaryFromFormData, recordAuditEvent } from "@/lib/audit/audit-log";
import { assertCanCreateSocialMedia } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { getIntlLanguage } from "@/lib/i18n/locales";
import { createServerAction } from "@/lib/server/create-server-action";

export interface CreatedSocialMedia {
	id: string;
	name: string;
	url: string;
	type: { type: string };
}

/**
 * Creates a `social_media` row from the inline modal in an entity form's social media section, so
 * the new record can be selected without leaving the form. Distinct from the identically named
 * action under `administrator/social-media/_lib`, which backs the standalone admin form and
 * redirects instead of returning the created row.
 *
 * Open to everyone who can edit a unit the record can be linked to. Creating a record changes
 * nothing public: it only shows up once it is linked, which the surrounding form does.
 *
 * Uses createServerAction because the success response carries typed data.
 */
export const createSocialMediaAction = createServerAction<CreatedSocialMedia>(
	{ access: "signed-in" },
	async function createSocialMediaAction(_state, formData, { user, realUser, isImpersonating }) {
		assert(user);
		await assertCanCreateSocialMedia(user);

		const locale = await getLocale();
		const t = await getExtracted();

		const result = await v.safeParseAsync(CreateSocialMediaSchema, getFormDataValues(formData), {
			lang: getIntlLanguage(locale),
		});

		if (!result.success) {
			const errors = v.flatten<typeof CreateSocialMediaSchema>(result.issues);
			return createActionStateError({
				message: errors.root ?? t("Invalid or missing fields."),
				validationErrors: errors.nested,
			});
		}

		const { name, url, type, duration } = result.output;

		const socialMediaType = await db.query.socialMediaTypes.findFirst({
			where: { type },
			columns: { id: true },
		});

		if (socialMediaType == null) {
			return createActionStateError({ message: t("Invalid social media type.") });
		}

		const created = await db.transaction(async (tx) => {
			const [row] = await tx
				.insert(schema.socialMedia)
				.values({
					name,
					url,
					typeId: socialMediaType.id,
					duration:
						duration?.start != null || duration?.end != null
							? { start: duration.start, end: duration.end }
							: null,
				})
				.returning({ id: schema.socialMedia.id });
			assert(row);

			await recordAuditEvent(tx, {
				actorUserId: user.id,
				impersonatedByUserId: isImpersonating ? realUser?.id : null,
				action: "create",
				subjectType: "social_media",
				subjectId: row.id,
				subjectLabel: name,
				summary: getAuditSummaryFromFormData(formData),
			});

			return row;
		});

		return createActionStateSuccess({
			data: { id: created.id, name, url, type: { type } },
		});
	},
);
