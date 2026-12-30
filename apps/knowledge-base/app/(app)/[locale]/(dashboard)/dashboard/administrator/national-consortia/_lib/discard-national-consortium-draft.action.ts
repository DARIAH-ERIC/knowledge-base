"use server";

import { discardDraftVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { organisationalUnitsLifecycleAdapter } from "@/lib/data/organisational-units.lifecycle-adapter";
import { createCommandAction } from "@/lib/server/create-command-action";

export const discardNationalConsortiumDraftAction = createCommandAction({
	access: "admin",
	audit: { action: "discard_draft", subjectType: "national_consortia" },
	revalidate: "/[locale]/dashboard/administrator/national-consortia",
	redirect: "/dashboard/administrator/national-consortia",

	async mutate(tx, [documentId]: [string], { user }) {
		await discardDraftVersionForAdmin(user, tx, documentId, organisationalUnitsLifecycleAdapter);
		return { subjectId: documentId };
	},
});
