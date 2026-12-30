import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { PairedRelationsCheck } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/paired-relations-check";
import { getDataIntegrityFindingsForAdmin } from "@/lib/data/data-integrity";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function PairedRelationsSection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const result = await getDataIntegrityFindingsForAdmin(user);

	return <PairedRelationsCheck result={result} />;
}
