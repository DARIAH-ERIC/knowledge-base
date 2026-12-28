import type { User } from "@dariah-eric/auth";
import type { ReactNode } from "react";

import { TextLinksCheck } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_components/text-links-check";
import { getTextLinkFindingsForAdmin } from "@/lib/data/data-integrity";

interface MaintenanceSectionProps {
	user: Pick<User, "role">;
}

export async function TextLinksSection(
	props: Readonly<MaintenanceSectionProps>,
): Promise<ReactNode> {
	const { user } = props;

	const findings = await getTextLinkFindingsForAdmin(user);

	return <TextLinksCheck findings={findings} />;
}
