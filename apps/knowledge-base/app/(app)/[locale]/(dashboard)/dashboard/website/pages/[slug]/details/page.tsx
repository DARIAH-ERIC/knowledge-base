import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { PageItemDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/pages/_components/page-details";
import { discardPageItemDraftAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/pages/_lib/discard-page-item-draft.action";
import { publishPageItemAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/pages/_lib/publish-page-item.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getPageItemDetailsForAdmin } from "@/lib/data/pages";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardWebsitePageItemDetailsPageProps extends PageProps<"/[locale]/dashboard/website/pages/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardWebsitePageItemDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Website dashboard - Page details"),
	});

	return metadata;
}

export default async function DashboardWebsitePageItemDetailsPage(
	props: Readonly<DashboardWebsitePageItemDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getPageItemDetailsForAdmin(user, { slug, version });

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		selectedVersion,
		pageItem,
		contentBlocks,
		selectedRelatedEntities,
		selectedRelatedResources,
	} = data;

	return (
		<PageItemDetails
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			contentBlocks={contentBlocks}
			discardDraftAction={discardPageItemDraftAction}
			documentId={documentId}
			hasDraft={hasDraftChanges}
			isPublished={isPublished}
			pageItem={pageItem}
			publishAction={publishPageItemAction}
			selectedVersion={selectedVersion}
		/>
	);
}
