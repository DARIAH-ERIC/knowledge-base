"use server";

import { revalidatePath } from "next/cache";

import { assertAdmin } from "@/lib/auth/session";
import {
	type MergeDuplicateAssetsResult,
	mergeDuplicateAssetsForAdmin,
} from "@/lib/data/asset-deduplication";
import { db } from "@/lib/db";
import { dispatchWebhook, getAssetCacheTags } from "@/lib/webhook/dispatch-webhook";

export async function mergeDuplicateAssetsAction(
	canonicalId: string,
	staleIds: Array<string>,
): Promise<MergeDuplicateAssetsResult> {
	const { user } = await assertAdmin();
	// Read before the merge re-points them: afterwards nothing references the stale copies.
	const cacheTags = await getAssetCacheTags(db, staleIds);
	const result = await mergeDuplicateAssetsForAdmin(user, canonicalId, staleIds);
	revalidatePath("/[locale]/dashboard/administrator/maintenance", "page");
	await dispatchWebhook({ tags: cacheTags });
	return result;
}
