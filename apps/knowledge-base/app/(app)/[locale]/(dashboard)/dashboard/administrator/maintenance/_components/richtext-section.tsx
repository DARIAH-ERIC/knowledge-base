import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { RichTextCleanup } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/richtext-cleanup";
import { getRichTextNeedingCleanupForAdmin } from "@/lib/data/richtext-cleanup";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function RichTextSection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const { blocks } = await getRichTextNeedingCleanupForAdmin(user);

	return <RichTextCleanup blocks={blocks} />;
}
