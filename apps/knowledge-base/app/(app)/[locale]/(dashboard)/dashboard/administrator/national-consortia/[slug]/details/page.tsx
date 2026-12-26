import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { NationalConsortiumDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/national-consortia/_components/national-consortia-details";
import { publishNationalConsortiumAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/national-consortia/_lib/publish-national-consortium.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getOrganisationalUnitDetailsForAdmin } from "@/lib/data/admin-organisational-units";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorNationalConsortiumDetailsPageProps extends PageProps<"/[locale]/dashboard/administrator/national-consortia/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorNationalConsortiumDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - View national consortium"),
	});

	return metadata;
}

export default async function DashboardAdministratorNationalConsortiumDetailsPage(
	props: Readonly<DashboardAdministratorNationalConsortiumDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getOrganisationalUnitDetailsForAdmin(user, {
		slug,
		unitType: "national_consortium",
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
		unit: nationalConsortium,
		selectedRelatedEntities,
		selectedRelatedResources,
		relations,
		selectedSocialMediaItems,
	} = data;

	return (
		<NationalConsortiumDetails
			documentId={documentId}
			hasDraft={hasDraftChanges}
			isPublished={isPublished}
			nationalConsortium={nationalConsortium}
			relations={relations}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			selectedSocialMediaItems={selectedSocialMediaItems}
			publishAction={publishNationalConsortiumAction}
			selectedVersion={selectedVersion}
		/>
	);
}
