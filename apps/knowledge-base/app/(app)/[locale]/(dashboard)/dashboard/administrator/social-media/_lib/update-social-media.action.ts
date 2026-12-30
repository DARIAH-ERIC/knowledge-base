"use server";

import { UpdateSocialMediaActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/social-media/_lib/update-social-media.schema";
import { dispatchSocialMediaWebhook, updateSocialMedia } from "@/lib/data/update-social-media";
import { createMutationAction } from "@/lib/server/create-mutation-action";

export const updateSocialMediaAction = createMutationAction({
	schema: UpdateSocialMediaActionInputSchema,
	access: "admin",
	audit: { action: "update", subjectType: "social_media" },
	revalidate: "/[locale]/dashboard/administrator/social-media",
	redirect: "/dashboard/administrator/social-media",

	async mutate(tx, input) {
		return { subjectId: input.id, successData: await updateSocialMedia(tx, input) };
	},

	// Create and delete need no dispatch: a new row is not linked yet, and a linked row cannot be
	// deleted here (the link tables reference it without cascade).
	async postCommit({ result }) {
		await dispatchSocialMediaWebhook(result.successData?.affectsSiteMetadata === true);
	},
});
