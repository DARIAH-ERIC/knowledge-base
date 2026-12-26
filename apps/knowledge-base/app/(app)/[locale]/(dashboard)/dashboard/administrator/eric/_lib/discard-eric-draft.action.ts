"use server";

import { discardDraftVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { organisationalUnitsLifecycleAdapter } from "@/lib/data/organisational-units.lifecycle-adapter";
import { createCommandAction } from "@/lib/server/create-command-action";

export const discardEricDraftAction = createCommandAction({
	access: "admin",
	audit: { action: "discard_draft", subjectType: "eric" },
	revalidate: "/[locale]/dashboard/administrator/eric",
	redirect: "/dashboard/administrator/eric",

	async mutate(tx, [documentId]: [string], { user }) {
		await discardDraftVersionForAdmin(user, tx, documentId, organisationalUnitsLifecycleAdapter);
		return { subjectId: documentId };
	},
});
