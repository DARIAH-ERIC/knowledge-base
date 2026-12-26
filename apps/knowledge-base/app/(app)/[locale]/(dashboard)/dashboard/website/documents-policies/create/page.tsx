import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import type { ReactNode } from "react";

import { DocumentOrPolicyCreateForm } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/documents-policies/_components/document-or-policy-create-form";
import { imageGridOptions } from "@/config/assets.config";
import { assertAuthenticated } from "@/lib/auth/session";
import { getMediaLibraryAssets } from "@/lib/data/assets";
import { getDocumentPolicyGroupOptionsForAdmin } from "@/lib/data/documents-policies";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardWebsiteCreateDocumentOrPolicyPageProps extends PageProps<"/[locale]/dashboard/website/documents-policies/create"> {}

export async function generateMetadata(
	_props: Readonly<DashboardWebsiteCreateDocumentOrPolicyPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Website dashboard - Create document or policy"),
	});

	return metadata;
}

export default async function DashboardWebsiteCreateDocumentOrPolicyPage(
	_props: Readonly<DashboardWebsiteCreateDocumentOrPolicyPageProps>,
): Promise<ReactNode> {
	const { user } = await assertAuthenticated();

	const [{ items: initialAssets }, groups] = await Promise.all([
		getMediaLibraryAssets({ imageUrlOptions: imageGridOptions, prefix: "documents" }),
		getDocumentPolicyGroupOptionsForAdmin(user),
	]);

	return <DocumentOrPolicyCreateForm groups={groups} initialAssets={initialAssets} />;
}
