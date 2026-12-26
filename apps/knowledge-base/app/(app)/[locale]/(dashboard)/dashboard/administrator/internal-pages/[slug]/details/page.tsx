import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { InternalPageDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/internal-pages/_components/internal-page-details";
import { discardInternalPageDraftAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/internal-pages/_lib/discard-internal-page-draft.action";
import { publishInternalPageAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/internal-pages/_lib/publish-internal-page.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getInternalPageDetailsForAdmin } from "@/lib/data/internal-pages";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorInternalPageDetailsPageProps extends PageProps<"/[locale]/dashboard/administrator/internal-pages/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorInternalPageDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	return createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - Internal page details"),
	});
}

export default async function DashboardAdministratorInternalPageDetailsPage(
	props: Readonly<DashboardAdministratorInternalPageDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getInternalPageDetailsForAdmin(user, { slug, version });

	if (data == null) {
		notFound();
	}

	const { documentId, hasDraftChanges, isPublished, selectedVersion, internalPage, contentBlocks } =
		data;

	return (
		<InternalPageDetails
			contentBlocks={contentBlocks}
			internalPage={internalPage}
			discardDraftAction={discardInternalPageDraftAction}
			documentId={documentId}
			hasDraft={!isPublished || hasDraftChanges}
			isPublished={isPublished}
			publishAction={publishInternalPageAction}
			selectedVersion={selectedVersion}
		/>
	);
}
