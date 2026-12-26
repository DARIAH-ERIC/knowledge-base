"use server";

import { discardDraftVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { internalPagesLifecycleAdapter } from "@/lib/data/internal-pages.lifecycle-adapter";
import { createCommandAction } from "@/lib/server/create-command-action";

export const discardInternalPageDraftAction = createCommandAction({
	access: "admin",
	audit: { action: "discard_draft", subjectType: "internal_pages" },
	revalidate: "/[locale]/dashboard/administrator/internal-pages",
	redirect: "/dashboard/administrator/internal-pages",

	async mutate(tx, [documentId]: [string], { user }) {
		await discardDraftVersionForAdmin(user, tx, documentId, internalPagesLifecycleAdapter);
		return { subjectId: documentId };
	},
});
