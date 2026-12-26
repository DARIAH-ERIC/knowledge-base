"use server";

import { publishVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { organisationalUnitsLifecycleAdapter } from "@/lib/data/organisational-units.lifecycle-adapter";
import { syncWebsiteDocumentForEntity } from "@/lib/search/website-index";
import { createCommandAction } from "@/lib/server/create-command-action";
import { dispatchWebhook } from "@/lib/webhook/dispatch-webhook";

export const publishNationalConsortiumAction = createCommandAction({
	access: "admin",
	audit: { action: "publish", subjectType: "national_consortia" },
	revalidate: "/[locale]/dashboard/administrator/national-consortia",
	redirect: "/dashboard/administrator/national-consortia",

	async mutate(tx, [documentId]: [string], { user }) {
		await publishVersionForAdmin(user, tx, documentId, organisationalUnitsLifecycleAdapter);
		return { subjectId: documentId };
	},

	async postCommit({ result }) {
		await syncWebsiteDocumentForEntity(result.subjectId);
		await dispatchWebhook({ tags: ["members-partners"] });
	},
});
