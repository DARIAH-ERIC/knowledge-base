"use server";

import { createCommandAction } from "@/lib/server/create-command-action";

/** Does nothing yet, so its tests can run and fail. */
export const deleteLinkedSocialMediaAction = createCommandAction({
	access: "admin",
	audit: { action: "delete", subjectType: "social_media" },

	mutate(_tx, _args: [string]) {
		return Promise.reject(new Error("Not implemented."));
	},
});
