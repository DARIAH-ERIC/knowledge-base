import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { InternalPageEditForm } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/internal-pages/_components/internal-page-edit";
import { assertAuthenticated } from "@/lib/auth/session";
import { getInternalPageEditDataForAdmin } from "@/lib/data/internal-pages";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorEditInternalPageProps extends PageProps<"/[locale]/dashboard/administrator/internal-pages/[slug]/edit"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorEditInternalPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	return createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - Edit internal page"),
	});
}

export default async function DashboardAdministratorEditInternalPage(
	props: Readonly<DashboardAdministratorEditInternalPageProps>,
): Promise<ReactNode> {
	const { params } = props;
	const [{ slug }, { user }] = await Promise.all([params, assertAuthenticated()]);

	const data = await getInternalPageEditDataForAdmin(user, slug);

	if (data == null) {
		notFound();
	}

	const { documentId, hasDraftChanges, isPublished, internalPage, contentBlocks } = data;

	return (
		<InternalPageEditForm
			contentBlocks={contentBlocks}
			documentId={documentId}
			hasDraftChanges={hasDraftChanges}
			internalPage={internalPage}
			isPublished={isPublished}
		/>
	);
}
