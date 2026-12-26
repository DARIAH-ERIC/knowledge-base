import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { FundingCallDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/funding-calls/_components/funding-call-details";
import { discardFundingCallDraftAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/funding-calls/_lib/discard-funding-call-draft.action";
import { publishFundingCallAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/funding-calls/_lib/publish-funding-call.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getFundingCallDetailsForAdmin } from "@/lib/data/funding-calls";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardWebsiteFundingCallsDetailsPageProps extends PageProps<"/[locale]/dashboard/website/funding-calls/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardWebsiteFundingCallsDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Website dashboard - Funding call details"),
	});

	return metadata;
}

export default async function DashboardWebsiteFundingCallsDetailsPage(
	props: Readonly<DashboardWebsiteFundingCallsDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getFundingCallDetailsForAdmin(user, { slug, version });

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		selectedVersion,
		fundingCall,
		contentBlocks,
		selectedRelatedEntities,
		selectedRelatedResources,
	} = data;

	return (
		<FundingCallDetails
			contentBlocks={contentBlocks}
			discardDraftAction={discardFundingCallDraftAction}
			documentId={documentId}
			fundingCall={fundingCall}
			hasDraft={hasDraftChanges}
			isPublished={isPublished}
			publishAction={publishFundingCallAction}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			selectedVersion={selectedVersion}
		/>
	);
}
