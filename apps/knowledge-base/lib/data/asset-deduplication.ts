import type { User } from "@dariah-eric/auth";
import {
	type DuplicateAssetGroup,
	type MergeDuplicateAssetsResult,
	findDuplicateAssets,
	mergeDuplicateAssets as mergeDuplicateAssetsShared,
} from "@dariah-eric/database/asset-deduplication-service";

import { assertAdminUser } from "@/lib/data/assert-admin-user";
import { db } from "@/lib/db";
import { type ImageUrlOptions, images } from "@/lib/images";

export type { MergeDuplicateAssetsResult } from "@dariah-eric/database/asset-deduplication-service";

export interface DuplicateAssetPreviewGroup extends DuplicateAssetGroup {
	assets: Array<DuplicateAssetGroup["assets"][number] & { url: string }>;
}

export async function getDuplicateAssetGroupsForAdmin(
	currentUser: Pick<User, "role">,
	params: {
		imageUrlOptions: ImageUrlOptions;
		label?: string;
	},
): Promise<{ groups: Array<DuplicateAssetPreviewGroup>; unhashedImages: number }> {
	assertAdminUser(currentUser);

	const { groups, unhashedImages } = await findDuplicateAssets(db, { label: params.label });
	return {
		groups: groups.map((group) => {
			return {
				...group,
				assets: group.assets.map((asset) => {
					return {
						...asset,
						url: images.generateSignedImageUrl({
							key: asset.key,
							options: params.imageUrlOptions,
						}).url,
					};
				}),
			};
		}),
		unhashedImages,
	};
}

export async function mergeDuplicateAssetsForAdmin(
	currentUser: Pick<User, "role">,
	canonicalId: string,
	staleIds: Array<string>,
): Promise<MergeDuplicateAssetsResult> {
	assertAdminUser(currentUser);

	return mergeDuplicateAssetsShared(db, canonicalId, staleIds);
}
