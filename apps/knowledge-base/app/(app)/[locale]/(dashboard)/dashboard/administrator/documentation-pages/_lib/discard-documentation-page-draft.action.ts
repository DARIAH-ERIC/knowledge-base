"use server";

import { documentationPagesLifecycleAdapter } from "@/lib/data/documentation-pages.lifecycle-adapter";
import { discardDraftVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { createCommandAction } from "@/lib/server/create-command-action";

export const discardDocumentationPageDraftAction = createCommandAction({
	access: "admin",
	audit: { action: "discard_draft", subjectType: "documentation_pages" },
	revalidate: "/[locale]/dashboard/administrator/documentation-pages",
	redirect: "/dashboard/administrator/documentation-pages",

	async mutate(tx, [documentId]: [string], { user }) {
		await discardDraftVersionForAdmin(user, tx, documentId, documentationPagesLifecycleAdapter);
		return { subjectId: documentId };
	},
});
