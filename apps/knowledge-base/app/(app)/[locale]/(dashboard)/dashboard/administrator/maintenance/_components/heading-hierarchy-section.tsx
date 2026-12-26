import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { HeadingHierarchyCheck } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/heading-hierarchy-check";
import { getHeadingHierarchyFindingsForAdmin } from "@/lib/data/data-integrity";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function HeadingHierarchySection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const result = await getHeadingHierarchyFindingsForAdmin(user);

	return <HeadingHierarchyCheck result={result} />;
}
