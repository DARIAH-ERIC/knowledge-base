import { isNonEmptyString } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";

import type { Database, Transaction } from "@/lib/db";
import type { ActionCaller } from "@/lib/server/action-access";

type AuditLogClient = Database | Transaction;

export type AuditLogAction = (typeof schema.auditLogActionEnum)[number];

export interface RecordAuditEventInput {
	/** The user the change is made as. */
	actorUserId: string | null;
	/**
	 * The admin who was impersonating `actorUserId`, if any. Required, so that no caller forgets it:
	 * without it, the change looks like one the impersonated user made. Actions get both ids from
	 * {@link getAuditActor}.
	 */
	impersonatedByUserId: string | null;
	action: AuditLogAction;
	subjectType: string;
	subjectId: string;
	/**
	 * Optional snapshot of the subject's human-readable label. Action wrappers populate this from the
	 * active transaction when possible, so audit rows stay readable even if the subject is later
	 * renamed or deleted. Manual callers should pass it when they already have the event-time label.
	 */
	subjectLabel?: string | null;
	summary?: Record<string, unknown>;
}

/** Who made a change, for the audit log: the user, and the admin acting as them, if any. */
export function getAuditActor(
	caller: Pick<ActionCaller, "isImpersonating" | "realUser" | "user">,
): Pick<RecordAuditEventInput, "actorUserId" | "impersonatedByUserId"> {
	const { isImpersonating, realUser, user } = caller;

	return {
		actorUserId: user?.id ?? null,
		impersonatedByUserId: isImpersonating ? (realUser?.id ?? null) : null,
	};
}

export async function recordAuditEvent(
	client: AuditLogClient,
	input: RecordAuditEventInput,
): Promise<void> {
	const {
		action,
		actorUserId,
		impersonatedByUserId,
		subjectId,
		subjectType,
		subjectLabel = null,
		summary = {},
	} = input;

	await client.insert(schema.auditLogs).values({
		action,
		actorUserId,
		impersonatedByUserId,
		subjectId,
		subjectType,
		subjectLabel,
		summary,
	});
}

/**
 * Derives the form-supplied part of an audit summary. Deliberately does NOT list the submitted
 * field names: every submit posts the whole form, so a field list is a constant that reads like a
 * changeset without being one. We only carry `intent` (which submit button / sub-action was used);
 * the meaningful "what happened" signal (e.g. `lifecycle: draft | published`) is added by each
 * action via its own `auditSummary`. See `formatAuditSummary` for how this is rendered.
 */
export function getAuditSummaryFromFormData(formData: FormData): Record<string, unknown> {
	const intent = formData.get("intent");
	return isNonEmptyString(intent) ? { intent } : {};
}
