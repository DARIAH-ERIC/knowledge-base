import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { MutuallyExclusiveRelationsCheck } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/mutually-exclusive-relations-check";
import { getMutuallyExclusiveUnitRelationFindingsForAdmin } from "@/lib/data/data-integrity";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function MutuallyExclusiveRelationsSection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const result = await getMutuallyExclusiveUnitRelationFindingsForAdmin(user);

	return <MutuallyExclusiveRelationsCheck result={result} />;
}
