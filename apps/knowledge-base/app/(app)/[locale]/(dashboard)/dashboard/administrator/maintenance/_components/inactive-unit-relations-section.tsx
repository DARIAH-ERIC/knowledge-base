import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { InactiveUnitRelationsCheck } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/inactive-unit-relations-check";
import { getInactiveUnitRelationFindingsForAdmin } from "@/lib/data/data-integrity";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function InactiveUnitRelationsSection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const result = await getInactiveUnitRelationFindingsForAdmin(user);

	return <InactiveUnitRelationsCheck result={result} />;
}
