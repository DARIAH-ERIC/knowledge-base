"use server";

import { revalidatePath } from "next/cache";

import { assertAdmin } from "@/lib/auth/session";
import {
	type DeleteUnusedSocialMediaResult,
	deleteUnusedSocialMediaForAdmin,
} from "@/lib/data/social-media-cleanup";

export async function deleteUnusedSocialMediaAction(
	ids: Array<string>,
): Promise<DeleteUnusedSocialMediaResult> {
	const { user } = await assertAdmin();

	const result = await deleteUnusedSocialMediaForAdmin(user, ids);

	revalidatePath("/[locale]/dashboard/administrator/maintenance", "page");

	return result;
}
