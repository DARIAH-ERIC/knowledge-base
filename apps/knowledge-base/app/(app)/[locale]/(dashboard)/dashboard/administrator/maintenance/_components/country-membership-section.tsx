import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { CountryMembershipCheck } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/country-membership-check";
import { getCountryMembershipFindingsForAdmin } from "@/lib/data/data-integrity";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function CountryMembershipSection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const result = await getCountryMembershipFindingsForAdmin(user);

	return <CountryMembershipCheck result={result} />;
}
