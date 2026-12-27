"use server";

import { UpdateSocialMediaActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/social-media/_lib/update-social-media.schema";
import { createMutationAction } from "@/lib/server/create-mutation-action";

/** Does nothing yet, so its tests can run and fail. */
export const updateLinkedSocialMediaAction = createMutationAction({
	schema: UpdateSocialMediaActionInputSchema,
	access: "admin",
	audit: { action: "update", subjectType: "social_media" },

	mutate() {
		return Promise.reject(new Error("Not implemented."));
	},
});
