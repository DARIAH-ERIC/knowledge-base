import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { GovernanceBodyDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/governance-bodies/_components/governance-body-details";
import { publishGovernanceBodyAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/governance-bodies/_lib/publish-governance-body.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getOrganisationalUnitDetailsForAdmin } from "@/lib/data/admin-organisational-units";
import { getPersonRelations } from "@/lib/data/person-relations";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorGovernanceBodyDetailsPageProps extends PageProps<"/[locale]/dashboard/administrator/governance-bodies/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorGovernanceBodyDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - View governance body"),
	});

	return metadata;
}

export default async function DashboardAdministratorGovernanceBodyDetailsPage(
	props: Readonly<DashboardAdministratorGovernanceBodyDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getOrganisationalUnitDetailsForAdmin(user, {
		slug,
		unitType: "governance_body",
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
		unit: governanceBody,
		selectedRelatedEntities,
		selectedRelatedResources,
		relations,
		selectedSocialMediaItems,
	} = data;

	const personRelations = await getPersonRelations(documentId);

	return (
		<GovernanceBodyDetails
			documentId={documentId}
			governanceBody={governanceBody}
			hasDraft={hasDraftChanges}
			isPublished={isPublished}
			personRelations={personRelations}
			relations={relations}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			selectedSocialMediaItems={selectedSocialMediaItems}
			publishAction={publishGovernanceBodyAction}
			selectedVersion={selectedVersion}
		/>
	);
}
