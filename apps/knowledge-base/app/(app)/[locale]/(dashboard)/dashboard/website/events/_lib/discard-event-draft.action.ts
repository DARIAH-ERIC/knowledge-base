"use server";

import { discardDraftVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { eventsLifecycleAdapter } from "@/lib/data/events.lifecycle-adapter";
import { createCommandAction } from "@/lib/server/create-command-action";

export const discardEventDraftAction = createCommandAction({
	access: "admin",
	audit: { action: "discard_draft", subjectType: "events" },
	revalidate: "/[locale]/dashboard/website/events",
	redirect: "/dashboard/website/events",

	async mutate(tx, [documentId]: [string], { user }) {
		await discardDraftVersionForAdmin(user, tx, documentId, eventsLifecycleAdapter);
		return { subjectId: documentId };
	},
});
