import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import type { ReactNode } from "react";

import { DocumentsPoliciesPage } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/documents-policies/_components/documents-policies-page";
import { imageGridOptions } from "@/config/assets.config";
import { assertAuthenticated } from "@/lib/auth/session";
import { getMediaLibraryAssets } from "@/lib/data/assets";
import { getDocumentsPoliciesOverviewForAdmin } from "@/lib/data/documents-policies";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardWebsiteDocumentsPoliciesPageProps extends PageProps<"/[locale]/dashboard/website/documents-policies"> {}

export async function generateMetadata(
	_props: Readonly<DashboardWebsiteDocumentsPoliciesPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Website dashboard - Documents and policies"),
	});

	return metadata;
}

export default async function DashboardWebsiteDocumentsPoliciesPage(
	_props: Readonly<DashboardWebsiteDocumentsPoliciesPageProps>,
): Promise<ReactNode> {
	const { user } = await assertAuthenticated();
	const [{ aliasOptions, aliases, groups, ungrouped }, { items: initialAssets }] =
		await Promise.all([
			getDocumentsPoliciesOverviewForAdmin(user),
			getMediaLibraryAssets({ imageUrlOptions: imageGridOptions, prefix: "documents" }),
		]);

	return (
		<DocumentsPoliciesPage
			aliasOptions={aliasOptions}
			aliases={aliases}
			groups={groups}
			initialAssets={initialAssets}
			ungrouped={ungrouped}
		/>
	);
}
