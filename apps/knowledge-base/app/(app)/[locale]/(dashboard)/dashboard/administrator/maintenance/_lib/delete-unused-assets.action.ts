"use server";

import { revalidatePath } from "next/cache";

import { assertAdmin } from "@/lib/auth/session";
import {
	type DeleteUnusedAssetsResult,
	deleteUnusedAssetsForAdmin,
} from "@/lib/data/asset-cleanup";

export async function deleteUnusedAssetsAction(
	ids: Array<string>,
): Promise<DeleteUnusedAssetsResult> {
	const { user } = await assertAdmin();

	const result = await deleteUnusedAssetsForAdmin(user, ids);

	revalidatePath("/[locale]/dashboard/administrator/maintenance", "page");

	return result;
}
