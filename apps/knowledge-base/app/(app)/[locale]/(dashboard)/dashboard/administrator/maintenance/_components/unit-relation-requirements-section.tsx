import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { UnitRelationRequirementsCheck } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/unit-relation-requirements-check";
import { getUnitRelationRequirementFindingsForAdmin } from "@/lib/data/data-integrity";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function UnitRelationRequirementsSection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const result = await getUnitRelationRequirementFindingsForAdmin(user);

	return <UnitRelationRequirementsCheck result={result} />;
}
