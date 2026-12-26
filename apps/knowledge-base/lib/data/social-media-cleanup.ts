import type { User } from "@dariah-eric/auth";
import {
	type DeleteUnusedSocialMediaResult,
	type UnusedSocialMedia,
	type UnusedSocialMediaResult,
	deleteUnusedSocialMedia as deleteUnusedSocialMediaShared,
	findUnusedSocialMedia,
} from "@dariah-eric/database/social-media-cleanup-service";

import { assertAdminUser } from "@/lib/data/assert-admin-user";
import { db } from "@/lib/db";

export type { DeleteUnusedSocialMediaResult, UnusedSocialMedia, UnusedSocialMediaResult };

/**
 * Dry run: lists social-media entries not referenced by any record, so an administrator can review
 * them before removing. See {@link findUnusedSocialMedia} for how "unused" is determined.
 */
export async function getUnusedSocialMediaForAdmin(
	currentUser: Pick<User, "role">,
): Promise<UnusedSocialMediaResult> {
	assertAdminUser(currentUser);

	return findUnusedSocialMedia(db);
}

/**
 * Removes the given unused social-media entries, delegating to the shared implementation (the same
 * one the `@dariah-eric/maintenance` cli uses) so the definition of "unused" and the delete/audit
 * behaviour never diverge.
 */
export async function deleteUnusedSocialMediaForAdmin(
	currentUser: Pick<User, "id" | "role">,
	ids: Array<string>,
): Promise<DeleteUnusedSocialMediaResult> {
	assertAdminUser(currentUser);

	return deleteUnusedSocialMediaShared(db, ids, { actorUserId: currentUser.id });
}
