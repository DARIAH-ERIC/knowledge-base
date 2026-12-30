import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { WebAddressesCheck } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/web-addresses-check";
import { getWebAddressFindingsForAdmin } from "@/lib/data/data-integrity";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function WebAddressesSection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const result = await getWebAddressFindingsForAdmin(user);

	return <WebAddressesCheck result={result} />;
}
