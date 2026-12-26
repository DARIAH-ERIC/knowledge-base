import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { SpotlightArticleDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/spotlight-articles/_components/spotlight-article-details";
import { discardSpotlightArticleDraftAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/spotlight-articles/_lib/discard-spotlight-article-draft.action";
import { publishSpotlightArticleAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/spotlight-articles/_lib/publish-spotlight-article.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getSpotlightArticleDetailsForAdmin } from "@/lib/data/spotlight-articles";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardWebsiteSpotlightArticleDetailsPageProps extends PageProps<"/[locale]/dashboard/website/spotlight-articles/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardWebsiteSpotlightArticleDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Website dashboard - Spotlight article details"),
	});

	return metadata;
}

export default async function DashboardWebsiteSpotlightArticleDetailsPage(
	props: Readonly<DashboardWebsiteSpotlightArticleDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getSpotlightArticleDetailsForAdmin(user, { slug, version });

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		selectedVersion,
		spotlightArticle,
		contentBlocks,
		contributors,
		selectedRelatedEntities,
		selectedRelatedResources,
	} = data;

	return (
		<SpotlightArticleDetails
			contributors={contributors}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			contentBlocks={contentBlocks}
			discardDraftAction={discardSpotlightArticleDraftAction}
			documentId={documentId}
			hasDraft={hasDraftChanges}
			isPublished={isPublished}
			publishAction={publishSpotlightArticleAction}
			selectedVersion={selectedVersion}
			spotlightArticle={spotlightArticle}
		/>
	);
}
