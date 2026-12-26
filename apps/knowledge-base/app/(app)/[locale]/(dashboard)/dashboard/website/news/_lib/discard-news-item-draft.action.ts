"use server";

import { discardDraftVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { newsLifecycleAdapter } from "@/lib/data/news.lifecycle-adapter";
import { createCommandAction } from "@/lib/server/create-command-action";

export const discardNewsItemDraftAction = createCommandAction({
	access: "admin",
	audit: { action: "discard_draft", subjectType: "news" },
	revalidate: "/[locale]/dashboard/website/news",
	redirect: "/dashboard/website/news",

	async mutate(tx, [documentId]: [string], { user }) {
		await discardDraftVersionForAdmin(user, tx, documentId, newsLifecycleAdapter);
		return { subjectId: documentId };
	},
});
