import type { User } from "@dariah-eric/auth";
import {
	type CleanRichTextResult,
	type RichTextCleanupBlock,
	type RichTextCleanupResult,
	cleanRichText as cleanRichTextShared,
	findRichTextNeedingCleanup,
} from "@dariah-eric/database/richtext-cleanup-service";

import { assertAdminUser } from "@/lib/data/assert-admin-user";
import { db } from "@/lib/db";

export type { CleanRichTextResult, RichTextCleanupBlock, RichTextCleanupResult };

/**
 * Dry run: lists rich-text content blocks (and accordion items) that normalisation would tidy, so
 * an administrator can review them before rewriting. See {@link findRichTextNeedingCleanup}.
 */
export async function getRichTextNeedingCleanupForAdmin(
	currentUser: Pick<User, "role">,
): Promise<RichTextCleanupResult> {
	assertAdminUser(currentUser);

	return findRichTextNeedingCleanup(db);
}

/**
 * Rewrites the given content blocks with their normalised rich text, delegating to the shared
 * implementation (the same one the `@dariah-eric/maintenance` cli uses) so normalisation and audit
 * behaviour never diverge.
 */
export async function cleanRichTextForAdmin(
	currentUser: Pick<User, "id" | "role">,
	ids: Array<string>,
): Promise<CleanRichTextResult> {
	assertAdminUser(currentUser);

	return cleanRichTextShared(db, ids, { actorUserId: currentUser.id });
}
