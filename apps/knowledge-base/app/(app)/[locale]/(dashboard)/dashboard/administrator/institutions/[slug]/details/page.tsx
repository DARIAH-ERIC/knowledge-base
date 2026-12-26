import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { InstitutionDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/institutions/_components/institution-details";
import { publishInstitutionAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/institutions/_lib/publish-institution.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getOrganisationalUnitDetailsForAdmin } from "@/lib/data/admin-organisational-units";
import { getPersonRelations } from "@/lib/data/person-relations";
import { getUnitProjectPartnerships } from "@/lib/data/project-partners";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorInstitutionDetailsPageProps extends PageProps<"/[locale]/dashboard/administrator/institutions/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorInstitutionDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - View institution"),
	});

	return metadata;
}

export default async function DashboardAdministratorInstitutionDetailsPage(
	props: Readonly<DashboardAdministratorInstitutionDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getOrganisationalUnitDetailsForAdmin(user, {
		slug,
		unitType: "institution",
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
		unit: institution,
		selectedRelatedEntities,
		selectedRelatedResources,
		relations,
		selectedSocialMediaItems,
	} = data;

	const [personRelations, projectPartnerships] = await Promise.all([
		getPersonRelations(documentId),
		getUnitProjectPartnerships(documentId),
	]);

	return (
		<InstitutionDetails
			documentId={documentId}
			institution={institution}
			hasDraft={hasDraftChanges}
			isPublished={isPublished}
			personRelations={personRelations}
			projectPartnerships={projectPartnerships}
			relations={relations}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			selectedSocialMediaItems={selectedSocialMediaItems}
			publishAction={publishInstitutionAction}
			selectedVersion={selectedVersion}
		/>
	);
}
