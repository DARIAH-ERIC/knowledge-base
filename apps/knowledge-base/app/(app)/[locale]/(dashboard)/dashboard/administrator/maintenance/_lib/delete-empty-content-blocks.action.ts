"use server";

import { revalidatePath } from "next/cache";

import { assertAdmin } from "@/lib/auth/session";
import {
	type DeleteEmptyContentBlocksResult,
	deleteEmptyContentBlocksForAdmin,
} from "@/lib/data/content-block-cleanup";
import { dispatchWebhookForAllContent } from "@/lib/webhook/dispatch-webhook";

export async function deleteEmptyContentBlocksAction(
	ids: Array<string>,
): Promise<DeleteEmptyContentBlocksResult> {
	const { user } = await assertAdmin();

	const result = await deleteEmptyContentBlocksForAdmin(user, ids);

	revalidatePath("/[locale]/dashboard/administrator/maintenance", "page");

	if (result.deletedCount > 0) {
		// The blocks may belong to published versions of any content type.
		await dispatchWebhookForAllContent();
	}

	return result;
}
