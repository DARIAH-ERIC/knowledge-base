import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { UnusedAssetsCleanup } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/unused-assets-cleanup";
import { imageGridOptions } from "@/config/assets.config";
import { getUnusedAssetsForAdmin } from "@/lib/data/asset-cleanup";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function UnusedAssetsSection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const { assets } = await getUnusedAssetsForAdmin(user, { imageUrlOptions: imageGridOptions });

	return <UnusedAssetsCleanup assets={assets} />;
}
