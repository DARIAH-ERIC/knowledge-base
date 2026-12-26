import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import type { ReactNode } from "react";

import { NavigationPage } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/navigation/_components/navigation-page";
import { assertAuthenticated } from "@/lib/auth/session";
import { getNavigationForAdmin } from "@/lib/data/navigation";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardWebsiteNavigationPageProps extends PageProps<"/[locale]/dashboard/website/navigation"> {}

export async function generateMetadata(
	_props: Readonly<DashboardWebsiteNavigationPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Website dashboard - Navigation"),
	});

	return metadata;
}

export default async function DashboardWebsiteNavigationPage(
	_props: Readonly<DashboardWebsiteNavigationPageProps>,
): Promise<ReactNode> {
	const { user } = await assertAuthenticated();
	const { entities, menus } = await getNavigationForAdmin(user);

	return <NavigationPage entities={entities} menus={menus} />;
}
