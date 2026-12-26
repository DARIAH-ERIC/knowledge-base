"use server";

import { discardDraftVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { organisationalUnitsLifecycleAdapter } from "@/lib/data/organisational-units.lifecycle-adapter";
import { createCommandAction } from "@/lib/server/create-command-action";

export const discardGovernanceBodyDraftAction = createCommandAction({
	access: "admin",
	audit: { action: "discard_draft", subjectType: "governance_bodies" },
	revalidate: "/[locale]/dashboard/administrator/governance-bodies",
	redirect: "/dashboard/administrator/governance-bodies",

	async mutate(tx, [documentId]: [string], { user }) {
		await discardDraftVersionForAdmin(user, tx, documentId, organisationalUnitsLifecycleAdapter);
		return { subjectId: documentId };
	},
});
