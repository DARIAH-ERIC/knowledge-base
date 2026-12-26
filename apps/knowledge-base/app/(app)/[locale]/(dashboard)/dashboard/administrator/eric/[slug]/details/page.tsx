import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { EricDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/eric/_components/eric-details";
import { publishEricAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/eric/_lib/publish-eric.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getOrganisationalUnitDetailsForAdmin } from "@/lib/data/admin-organisational-units";
import { getEricReverseRelationGroups } from "@/lib/data/eric";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorEricDetailsPageProps extends PageProps<"/[locale]/dashboard/administrator/eric/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorEricDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - View DARIAH ERIC"),
	});

	return metadata;
}

export default async function DashboardAdministratorEricDetailsPage(
	props: Readonly<DashboardAdministratorEricDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getOrganisationalUnitDetailsForAdmin(user, {
		slug,
		unitType: "eric",
		version,
	});

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		selectedVersion,
		unit: eric,
		selectedRelatedEntities,
		selectedRelatedResources,
		selectedSocialMediaItems,
	} = data;

	const reverseRelationGroups = await getEricReverseRelationGroups(documentId);

	return (
		<EricDetails
			documentId={documentId}
			eric={eric}
			hasDraft={hasDraftChanges}
			isPublished={isPublished}
			publishAction={publishEricAction}
			reverseRelationGroups={reverseRelationGroups}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			selectedSocialMediaItems={selectedSocialMediaItems}
			selectedVersion={selectedVersion}
		/>
	);
}
