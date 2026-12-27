"use server";

import { UpdateSocialMediaActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/social-media/_lib/update-social-media.schema";
import { assertCan } from "@/lib/auth/permissions";
import {
	dispatchSocialMediaWebhook,
	lockSocialMedia,
	updateSocialMedia,
} from "@/lib/data/update-social-media";
import { createMutationAction } from "@/lib/server/create-mutation-action";

/**
 * Edits a social media record from the social media section of a delegated (non-admin) form.
 * Allowed when the user may edit everything the record is linked to. Unlike the rest of such a
 * form, the change is not a draft: records have no versions, so it is public right away.
 */
export const updateLinkedSocialMediaAction = createMutationAction({
	schema: UpdateSocialMediaActionInputSchema,
	access: "signed-in",
	audit: { action: "update", subjectType: "social_media" },
	revalidate: "/[locale]/dashboard",

	async mutate(tx, input, ctx) {
		await lockSocialMedia(tx, input.id);
		await assertCan(ctx.user, "update", { type: "social_media", id: input.id }, tx);

		const { affectsSiteMetadata } = await updateSocialMedia(tx, input);

		return { subjectId: input.id, postCommitData: { affectsSiteMetadata } };
	},

	async postCommit({ result }) {
		await dispatchSocialMediaWebhook(result.postCommitData?.affectsSiteMetadata === true);
	},
});
