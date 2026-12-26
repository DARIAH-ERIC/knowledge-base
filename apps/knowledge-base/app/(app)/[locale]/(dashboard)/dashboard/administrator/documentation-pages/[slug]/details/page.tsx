import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { DocumentationPageDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/documentation-pages/_components/documentation-page-details";
import { discardDocumentationPageDraftAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/documentation-pages/_lib/discard-documentation-page-draft.action";
import { publishDocumentationPageAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/documentation-pages/_lib/publish-documentation-page.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getDocumentationPageDetailsForAdmin } from "@/lib/data/documentation-pages";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorDocumentationPageDetailsPageProps extends PageProps<"/[locale]/dashboard/administrator/documentation-pages/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorDocumentationPageDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	return createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - Documentation page details"),
	});
}

export default async function DashboardAdministratorDocumentationPageDetailsPage(
	props: Readonly<DashboardAdministratorDocumentationPageDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getDocumentationPageDetailsForAdmin(user, { slug, version });

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		selectedVersion,
		documentationPage,
		contentBlocks,
	} = data;

	return (
		<DocumentationPageDetails
			contentBlocks={contentBlocks}
			documentationPage={documentationPage}
			discardDraftAction={discardDocumentationPageDraftAction}
			documentId={documentId}
			hasDraft={!isPublished || hasDraftChanges}
			isPublished={isPublished}
			publishAction={publishDocumentationPageAction}
			selectedVersion={selectedVersion}
		/>
	);
}
