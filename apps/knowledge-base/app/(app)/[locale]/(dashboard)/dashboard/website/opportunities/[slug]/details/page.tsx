import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { OpportunityDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/opportunities/_components/opportunity-details";
import { discardOpportunityDraftAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/opportunities/_lib/discard-opportunity-draft.action";
import { publishOpportunityAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/opportunities/_lib/publish-opportunity.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getOpportunityDetailsForAdmin } from "@/lib/data/opportunities";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardWebsiteOpportunitiesDetailsPageProps extends PageProps<"/[locale]/dashboard/website/opportunities/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardWebsiteOpportunitiesDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Website dashboard - Opportunity details"),
	});

	return metadata;
}

export default async function DashboardWebsiteOpportunitiesDetailsPage(
	props: Readonly<DashboardWebsiteOpportunitiesDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getOpportunityDetailsForAdmin(user, { slug, version });

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		selectedVersion,
		opportunity,
		contentBlocks,
		selectedRelatedEntities,
		selectedRelatedResources,
	} = data;

	return (
		<OpportunityDetails
			contentBlocks={contentBlocks}
			discardDraftAction={discardOpportunityDraftAction}
			documentId={documentId}
			hasDraft={hasDraftChanges}
			isPublished={isPublished}
			opportunity={opportunity}
			publishAction={publishOpportunityAction}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			selectedVersion={selectedVersion}
		/>
	);
}
