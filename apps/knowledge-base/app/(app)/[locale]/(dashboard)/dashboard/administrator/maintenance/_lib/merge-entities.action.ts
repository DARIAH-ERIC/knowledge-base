"use server";

import { resolveEntityDocumentLabel } from "@/lib/data/audit-log";
import { mergeEntitiesForAdmin } from "@/lib/data/entity-merge";
import type { MergeSummary } from "@/lib/data/merge-summary";
import {
	type WebsiteDocumentDescriptor,
	deleteWebsiteDocument,
	getWebsiteDocumentDescriptorByEntityId,
	syncWebsiteDocumentForEntity,
} from "@/lib/search/website-index";
import { createCommandAction } from "@/lib/server/create-command-action";
import { dispatchWebhookForEntityType } from "@/lib/webhook/dispatch-webhook";

interface MergeEntitiesActionResult {
	subjectId: string;
	subjectLabel: string | null;
	targetId: string;
	entityType: string;
	/** The soon-to-be-deleted source's website document — removed after the merge commits. */
	sourceDescriptor: WebsiteDocumentDescriptor | null;
	auditSummary: Record<string, unknown>;
	/** What the merge re-pointed, listed in the UI once it succeeds. */
	successData: { summary: MergeSummary };
}

export const mergeEntitiesAction = createCommandAction({
	access: "admin",
	audit: { action: "delete", subjectType: "entities" },
	revalidate: "/[locale]/dashboard/administrator/maintenance",

	async mutate(
		tx,
		[sourceId, targetId]: [string, string],
		{ user },
	): Promise<MergeEntitiesActionResult> {
		// Capture the source's website document before it is deleted (read outside the tx).
		const sourceDescriptor = await getWebsiteDocumentDescriptorByEntityId(sourceId, tx);

		// Snapshot the source's label before the merge deletes it: the audit subject is the entity
		// that goes away, so the wrapper's own (post-mutate) resolution would find nothing left and
		// the row would render as "entities #<uuid>".
		const subjectLabel = await resolveEntityDocumentLabel(tx, sourceId);

		const result = await mergeEntitiesForAdmin(user, tx, sourceId, targetId);

		return {
			subjectId: sourceId,
			subjectLabel,
			targetId: result.targetId,
			entityType: result.type,
			sourceDescriptor,
			auditSummary: {
				sourceId,
				targetId: result.targetId,
				type: result.type,
				repointed: result.summary,
			},
			successData: { summary: result.summary },
		};
	},

	async postCommit({ result }) {
		if (result.sourceDescriptor != null) {
			await deleteWebsiteDocument(result.sourceDescriptor);
		}
		await syncWebsiteDocumentForEntity(result.targetId);
		const { summary } = result.successData;
		await dispatchWebhookForEntityType(
			result.entityType as Parameters<typeof dispatchWebhookForEntityType>[0],
			// The navigation is part of every page, and there is one tag for all projects, so only refresh
			// them when a navigation item, or a partner of a project, changed.
			[
				...(summary.navigation_items != null ? (["navigation"] as const) : []),
				...(summary.projects_to_organisational_units != null ? (["projects"] as const) : []),
			],
		);
	},
});
