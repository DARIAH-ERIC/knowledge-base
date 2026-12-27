"use server";

import { publishVersionForAdmin } from "@/lib/data/entity-lifecycle";
import { organisationalUnitsLifecycleAdapter } from "@/lib/data/organisational-units.lifecycle-adapter";
import { willChangeProjectPartner } from "@/lib/data/published-project-partners";
import { syncWebsiteDocumentForEntity } from "@/lib/search/website-index";
import { createCommandAction } from "@/lib/server/create-command-action";
import { dispatchWebhook } from "@/lib/webhook/dispatch-webhook";

export const publishInstitutionAction = createCommandAction({
	access: "admin",
	audit: { action: "publish", subjectType: "institutions" },
	revalidate: "/[locale]/dashboard/administrator/institutions",
	redirect: "/dashboard/administrator/institutions",

	async mutate(tx, [documentId]: [string], { user }) {
		const affectsProjects = await willChangeProjectPartner(tx, documentId);
		await publishVersionForAdmin(user, tx, documentId, organisationalUnitsLifecycleAdapter);
		return { subjectId: documentId, postCommitData: { affectsProjects } };
	},

	async postCommit({ result }) {
		await syncWebsiteDocumentForEntity(result.subjectId);
		await dispatchWebhook({
			tags: [
				"members-partners",
				...(result.postCommitData.affectsProjects ? (["projects"] as const) : []),
			],
		});
	},
});
