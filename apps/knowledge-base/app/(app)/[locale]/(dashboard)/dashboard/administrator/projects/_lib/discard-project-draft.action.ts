"use server";

import { discardDraftVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { projectsLifecycleAdapter } from "@/lib/data/projects.lifecycle-adapter";
import { createCommandAction } from "@/lib/server/create-command-action";

export const discardProjectDraftAction = createCommandAction({
	access: "admin",
	audit: { action: "discard_draft", subjectType: "projects" },
	revalidate: "/[locale]/dashboard/administrator/projects",
	redirect: "/dashboard/administrator/projects",

	async mutate(tx, [documentId]: [string], { user }) {
		await discardDraftVersionForAdmin(user, tx, documentId, projectsLifecycleAdapter);
		return { subjectId: documentId };
	},
});
