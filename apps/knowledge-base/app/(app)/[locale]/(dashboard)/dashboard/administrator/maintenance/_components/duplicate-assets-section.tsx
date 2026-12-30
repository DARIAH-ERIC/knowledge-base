import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { DuplicateAssets } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/duplicate-assets";
import { imageGridOptions } from "@/config/assets.config";
import { getDuplicateAssetGroupsForAdmin } from "@/lib/data/asset-deduplication";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function DuplicateAssetsSection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const { groups, unhashedImages } = await getDuplicateAssetGroupsForAdmin(user, {
		imageUrlOptions: imageGridOptions,
	});
	return <DuplicateAssets groups={groups} unhashedImages={unhashedImages} />;
}
