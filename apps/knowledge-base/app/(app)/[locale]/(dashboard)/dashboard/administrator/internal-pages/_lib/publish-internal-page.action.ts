"use server";

import { publishVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { internalPagesLifecycleAdapter } from "@/lib/data/internal-pages.lifecycle-adapter";
import { createCommandAction } from "@/lib/server/create-command-action";

export const publishInternalPageAction = createCommandAction({
	access: "admin",
	audit: { action: "publish", subjectType: "internal_pages" },
	revalidate: "/[locale]/dashboard/administrator/internal-pages",
	redirect: "/dashboard/administrator/internal-pages",

	async mutate(tx, [documentId]: [string], { user }) {
		await publishVersionForAdmin(user, tx, documentId, internalPagesLifecycleAdapter);
		return { subjectId: documentId };
	},
});
