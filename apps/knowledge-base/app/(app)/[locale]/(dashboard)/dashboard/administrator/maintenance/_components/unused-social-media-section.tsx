import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { UnusedSocialMediaCleanup } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/unused-social-media-cleanup";
import { getUnusedSocialMediaForAdmin } from "@/lib/data/social-media-cleanup";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function UnusedSocialMediaSection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const { items } = await getUnusedSocialMediaForAdmin(user);

	return <UnusedSocialMediaCleanup items={items} />;
}
