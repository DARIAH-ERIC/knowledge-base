import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { EmptyContentBlocksCleanup } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/empty-content-blocks-cleanup";
import { getEmptyContentBlocksForAdmin } from "@/lib/data/content-block-cleanup";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function EmptyContentBlocksSection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const { blocks } = await getEmptyContentBlocksForAdmin(user);

	return <EmptyContentBlocksCleanup blocks={blocks} />;
}
