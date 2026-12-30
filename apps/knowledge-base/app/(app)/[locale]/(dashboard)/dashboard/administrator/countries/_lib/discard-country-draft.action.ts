"use server";

import { discardDraftVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { organisationalUnitsLifecycleAdapter } from "@/lib/data/organisational-units.lifecycle-adapter";
import { createCommandAction } from "@/lib/server/create-command-action";

export const discardCountryDraftAction = createCommandAction({
	access: "admin",
	audit: { action: "discard_draft", subjectType: "countries" },
	revalidate: "/[locale]/dashboard/administrator/countries",
	redirect: "/dashboard/administrator/countries",

	async mutate(tx, [documentId]: [string], { user }) {
		await discardDraftVersionForAdmin(user, tx, documentId, organisationalUnitsLifecycleAdapter);
		return { subjectId: documentId };
	},
});
