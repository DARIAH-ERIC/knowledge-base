/** The disallowed operations a mutation can reject with a message that is safe to show the user. */
export type UserFacingErrorKind =
	| "admin-account-change-not-allowed"
	| "admin-account-deletion-not-allowed"
	| "campaign-amount-required"
	| "campaign-not-launchable"
	| "document-linked-to-user"
	| "embed-block-incomplete"
	| "frozen-report-role-conflict"
	| "image-block-without-asset"
	| "invitation-email-not-sent"
	| "invitation-not-pending"
	| "last-admin-manager"
	| "missing-dariah-eric"
	| "missing-paired-relation-unit"
	| "navigation-item-child-without-link"
	| "navigation-item-invalid-parent"
	| "navigation-item-link-with-children"
	| "other-campaign-open"
	| "own-account-deletion"
	| "published-slug-rename"
	| "record-not-found"
	| "referenced-by-report"
	| "relation-end-before-start"
	| "relation-not-endable"
	| "relation-period-overlap"
	| "report-not-acceptable"
	| "report-not-editable"
	| "report-not-submittable"
	| "rich-text-embedded-media"
	| "service-kpi-conflict"
	| "slug-too-long"
	| "social-media-kpi-conflict"
	| "sshoc-service-deletion";

/**
 * A failure a mutation raises on purpose, having recognised a disallowed operation, so the action
 * wrapper can turn it into a specific message instead of a generic "internal server error".
 *
 * This is the deliberate counterpart to the database-error translation in `lib/db/errors.ts`: that
 * one _infers_ a safe message from a driver error code after the fact, whereas this is thrown by
 * code that already knows exactly what it refused and why.
 */
export class UserFacingError extends Error {
	readonly kind: UserFacingErrorKind;

	constructor(kind: UserFacingErrorKind) {
		super(kind);
		this.name = "UserFacingError";
		this.kind = kind;
	}
}

/**
 * Find a `UserFacingError` in `error` or its cause chain.
 *
 * Walks the chain because a transaction wrapper may re-wrap what a mutation threw, exactly as the
 * database-error detectors do.
 */
export function findUserFacingError(error: unknown): UserFacingError | null {
	let current: unknown = error;
	for (let depth = 0; depth < 5 && current != null; depth++) {
		if (current instanceof UserFacingError) {
			return current;
		}
		current = (current as { cause?: unknown }).cause;
	}
	return null;
}
