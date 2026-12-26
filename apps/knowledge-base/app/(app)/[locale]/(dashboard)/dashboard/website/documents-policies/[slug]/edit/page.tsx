import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { DocumentOrPolicyEditForm } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/documents-policies/_components/document-or-policy-edit";
import { imageGridOptions } from "@/config/assets.config";
import { assertAuthenticated } from "@/lib/auth/session";
import { getMediaLibraryAssets } from "@/lib/data/assets";
import {
	getDocumentOrPolicyEditDataForAdmin,
	getDocumentPolicyGroupOptionsForAdmin,
} from "@/lib/data/documents-policies";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardWebsiteEditDocumentOrPolicyPageProps extends PageProps<"/[locale]/dashboard/website/documents-policies/[slug]/edit"> {}

export async function generateMetadata(
	_props: Readonly<DashboardWebsiteEditDocumentOrPolicyPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Website dashboard - Edit document or policy"),
	});

	return metadata;
}

export default async function DashboardWebsiteEditDocumentOrPolicyPage(
	props: Readonly<DashboardWebsiteEditDocumentOrPolicyPageProps>,
): Promise<ReactNode> {
	const { params } = props;
	const [{ slug }, { user }] = await Promise.all([params, assertAuthenticated()]);

	const [data, { items: initialAssets }, groups] = await Promise.all([
		getDocumentOrPolicyEditDataForAdmin(user, slug),
		getMediaLibraryAssets({ imageUrlOptions: imageGridOptions, prefix: "documents" }),
		getDocumentPolicyGroupOptionsForAdmin(user),
	]);

	if (data == null) {
		notFound();
	}

	const { documentId, hasDraftChanges, isPublished, documentOrPolicy, contentBlocks } = data;

	return (
		<DocumentOrPolicyEditForm
			contentBlocks={contentBlocks}
			documentId={documentId}
			documentOrPolicy={documentOrPolicy}
			groups={groups}
			hasDraftChanges={hasDraftChanges}
			initialAssets={initialAssets}
			isPublished={isPublished}
		/>
	);
}
