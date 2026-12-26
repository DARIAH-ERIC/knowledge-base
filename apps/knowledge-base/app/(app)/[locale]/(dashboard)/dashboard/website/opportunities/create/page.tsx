import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import type { ReactNode } from "react";

import { OpportunityCreateForm } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/opportunities/_components/opportunity-create-form";
import { imageGridOptions } from "@/config/assets.config";
import { assertAuthenticated } from "@/lib/auth/session";
import { getMediaLibraryAssets } from "@/lib/data/assets";
import { getOpportunitySourcesForAdmin } from "@/lib/data/opportunities";
import { getEntityRelationOptions, getResourceRelationOptions } from "@/lib/data/relations";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardWebsiteCreateOpportunityPageProps extends PageProps<"/[locale]/dashboard/website/opportunities/create"> {}

export async function generateMetadata(
	_props: Readonly<DashboardWebsiteCreateOpportunityPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - Create opportunity"),
	});

	return metadata;
}

export default async function DashboardWebsiteCreateOpportunityPage(
	_props: Readonly<DashboardWebsiteCreateOpportunityPageProps>,
): Promise<ReactNode> {
	const { user } = await assertAuthenticated();

	const [{ items: initialAssets }, sources, initialRelatedEntities, initialRelatedResources] =
		await Promise.all([
			getMediaLibraryAssets({ imageUrlOptions: imageGridOptions, prefix: "images" }),
			getOpportunitySourcesForAdmin(user),
			getEntityRelationOptions(),
			getResourceRelationOptions(),
		]);

	return (
		<OpportunityCreateForm
			initialAssets={initialAssets}
			initialRelatedEntityItems={initialRelatedEntities.items}
			initialRelatedEntityTotal={initialRelatedEntities.total}
			initialRelatedResourceItems={initialRelatedResources.items}
			initialRelatedResourceTotal={initialRelatedResources.total}
			sources={sources}
		/>
	);
}
