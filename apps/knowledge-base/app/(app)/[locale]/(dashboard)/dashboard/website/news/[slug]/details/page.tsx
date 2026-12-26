import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { NewsItemDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/news/_components/news-details";
import { discardNewsItemDraftAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/news/_lib/discard-news-item-draft.action";
import { publishNewsItemAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/news/_lib/publish-news-item.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getNewsItemDetailsForAdmin } from "@/lib/data/news";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardWebsiteNewsItemDetailsPageProps extends PageProps<"/[locale]/dashboard/website/news/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardWebsiteNewsItemDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Website dashboard - News Item details"),
	});

	return metadata;
}

export default async function DashboardWebsiteNewsItemDetailsPage(
	props: Readonly<DashboardWebsiteNewsItemDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getNewsItemDetailsForAdmin(user, { slug, version });

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		selectedVersion,
		newsItem,
		contentBlocks,
		selectedRelatedEntities,
		selectedRelatedResources,
	} = data;

	return (
		<NewsItemDetails
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			contentBlocks={contentBlocks}
			discardDraftAction={discardNewsItemDraftAction}
			documentId={documentId}
			hasDraft={hasDraftChanges}
			isPublished={isPublished}
			newsItem={newsItem}
			publishAction={publishNewsItemAction}
			selectedVersion={selectedVersion}
		/>
	);
}
