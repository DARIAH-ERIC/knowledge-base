import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { DocumentOrPolicyDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/documents-policies/_components/document-or-policy-details";
import { discardDocumentOrPolicyDraftAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/documents-policies/_lib/discard-document-or-policy-draft.action";
import { publishDocumentOrPolicyAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/documents-policies/_lib/publish-document-or-policy.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getDocumentOrPolicyDetailsForAdmin } from "@/lib/data/documents-policies";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardWebsiteDocumentOrPolicyDetailsPageProps extends PageProps<"/[locale]/dashboard/website/documents-policies/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardWebsiteDocumentOrPolicyDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Website dashboard - Document or policy details"),
	});

	return metadata;
}

export default async function DashboardWebsiteDocumentOrPolicyDetailsPage(
	props: Readonly<DashboardWebsiteDocumentOrPolicyDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getDocumentOrPolicyDetailsForAdmin(user, { slug, version });

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		selectedVersion,
		documentOrPolicy,
		contentBlocks,
	} = data;

	return (
		<DocumentOrPolicyDetails
			contentBlocks={contentBlocks}
			discardDraftAction={discardDocumentOrPolicyDraftAction}
			documentId={documentId}
			documentOrPolicy={documentOrPolicy}
			hasDraft={!isPublished || hasDraftChanges}
			isPublished={isPublished}
			publishAction={publishDocumentOrPolicyAction}
			selectedVersion={selectedVersion}
		/>
	);
}
