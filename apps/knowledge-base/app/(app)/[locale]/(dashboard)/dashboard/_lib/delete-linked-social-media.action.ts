"use server";

import * as schema from "@dariah-eric/database/schema";

import { assertCan } from "@/lib/auth/permissions";
import { resolveAuditSubjectLabel } from "@/lib/data/audit-log";
import { assertNotReferencedByReports } from "@/lib/data/report-references";
import { isSocialMediaLinkedToPublishedEric } from "@/lib/data/social-media-relations";
import { dispatchSocialMediaWebhook, lockSocialMedia } from "@/lib/data/update-social-media";
import { eq } from "@/lib/db/sql";
import { createCommandAction } from "@/lib/server/create-command-action";

/**
 * Deletes a social media record from the social media section of a delegated (non-admin) form,
 * together with its links to organisational units, in drafts as well as on published pages. Allowed
 * when the user may edit everything the record is linked to. Records used in a report are kept.
 */
export const deleteLinkedSocialMediaAction = createCommandAction({
	access: "signed-in",
	audit: { action: "delete", subjectType: "social_media" },
	revalidate: "/[locale]/dashboard",

	async mutate(tx, [id]: [string], ctx) {
		await lockSocialMedia(tx, id);
		await assertCan(ctx.user, "delete", { type: "social_media", id }, tx);
		await assertNotReferencedByReports(tx, { type: "social_media", id });

		// Both have to be read while the row and its links still exist.
		const subjectLabel = await resolveAuditSubjectLabel("social_media", id, tx);
		const affectsSiteMetadata = await isSocialMediaLinkedToPublishedEric(tx, [id]);

		await tx
			.delete(schema.organisationalUnitsToSocialMedia)
			.where(eq(schema.organisationalUnitsToSocialMedia.socialMediaId, id));
		await tx.delete(schema.socialMedia).where(eq(schema.socialMedia.id, id));

		return { subjectId: id, subjectLabel, postCommitData: { affectsSiteMetadata } };
	},

	async postCommit({ result }) {
		await dispatchSocialMediaWebhook(result.postCommitData.affectsSiteMetadata);
	},
});
