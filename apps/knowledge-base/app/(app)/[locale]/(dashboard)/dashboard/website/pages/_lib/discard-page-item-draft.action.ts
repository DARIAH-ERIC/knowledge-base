"use server";

import { discardDraftVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { pagesLifecycleAdapter } from "@/lib/data/pages.lifecycle-adapter";
import { createCommandAction } from "@/lib/server/create-command-action";

export const discardPageItemDraftAction = createCommandAction({
	access: "admin",
	audit: { action: "discard_draft", subjectType: "pages" },
	revalidate: "/[locale]/dashboard/website/pages",
	redirect: "/dashboard/website/pages",

	async mutate(tx, [documentId]: [string], { user }) {
		await discardDraftVersionForAdmin(user, tx, documentId, pagesLifecycleAdapter);
		return { subjectId: documentId };
	},
});
