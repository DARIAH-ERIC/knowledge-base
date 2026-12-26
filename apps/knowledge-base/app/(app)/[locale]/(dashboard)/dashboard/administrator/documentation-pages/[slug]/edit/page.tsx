import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { DocumentationPageEditForm } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/documentation-pages/_components/documentation-page-edit";
import { assertAuthenticated } from "@/lib/auth/session";
import { getDocumentationPageEditDataForAdmin } from "@/lib/data/documentation-pages";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorEditDocumentationPageProps extends PageProps<"/[locale]/dashboard/administrator/documentation-pages/[slug]/edit"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorEditDocumentationPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	return createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - Edit documentation page"),
	});
}

export default async function DashboardAdministratorEditDocumentationPage(
	props: Readonly<DashboardAdministratorEditDocumentationPageProps>,
): Promise<ReactNode> {
	const { params } = props;
	const [{ slug }, { user }] = await Promise.all([params, assertAuthenticated()]);

	const data = await getDocumentationPageEditDataForAdmin(user, slug);

	if (data == null) {
		notFound();
	}

	const { documentId, hasDraftChanges, isPublished, documentationPage, contentBlocks } = data;

	return (
		<DocumentationPageEditForm
			contentBlocks={contentBlocks}
			documentId={documentId}
			documentationPage={documentationPage}
			hasDraftChanges={hasDraftChanges}
			isPublished={isPublished}
		/>
	);
}
