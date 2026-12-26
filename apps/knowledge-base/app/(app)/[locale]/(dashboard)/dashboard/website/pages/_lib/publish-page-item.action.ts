"use server";

import { publishVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { pagesLifecycleAdapter } from "@/lib/data/pages.lifecycle-adapter";
import { syncWebsiteDocumentForEntity } from "@/lib/search/website-index";
import { createCommandAction } from "@/lib/server/create-command-action";
import { dispatchWebhook } from "@/lib/webhook/dispatch-webhook";

export const publishPageItemAction = createCommandAction({
	access: "admin",
	audit: { action: "publish", subjectType: "pages" },
	revalidate: "/[locale]/dashboard/website/pages",
	redirect: "/dashboard/website/pages",

	async mutate(tx, [documentId]: [string], { user }) {
		await publishVersionForAdmin(user, tx, documentId, pagesLifecycleAdapter);
		return { subjectId: documentId };
	},

	async postCommit({ result }) {
		await syncWebsiteDocumentForEntity(result.subjectId);
		await dispatchWebhook({ tags: ["pages"] });
	},
});
