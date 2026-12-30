"use server";

import { discardDraftVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { fundingCallsLifecycleAdapter } from "@/lib/data/funding-calls.lifecycle-adapter";
import { createCommandAction } from "@/lib/server/create-command-action";

export const discardFundingCallDraftAction = createCommandAction({
	access: "admin",
	audit: { action: "discard_draft", subjectType: "funding_calls" },
	revalidate: "/[locale]/dashboard/website/funding-calls",
	redirect: "/dashboard/website/funding-calls",

	async mutate(tx, [documentId]: [string], { user }) {
		await discardDraftVersionForAdmin(user, tx, documentId, fundingCallsLifecycleAdapter);
		return { subjectId: documentId };
	},
});
