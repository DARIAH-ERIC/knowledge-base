import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { WorkingGroupDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/working-groups/_components/working-group-details";
import { publishWorkingGroupAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/working-groups/_lib/publish-working-group.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getOrganisationalUnitDetailsForAdmin } from "@/lib/data/admin-organisational-units";
import { getPersonRelations } from "@/lib/data/person-relations";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorWorkingGroupDetailsPageProps extends PageProps<"/[locale]/dashboard/administrator/working-groups/[slug]/edit"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorWorkingGroupDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - View working group"),
	});

	return metadata;
}

export default async function DashboardAdministratorWorkingGroupDetailsPage(
	props: Readonly<DashboardAdministratorWorkingGroupDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getOrganisationalUnitDetailsForAdmin(user, {
		slug,
		unitType: "working_group",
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
		unit: workingGroup,
		selectedRelatedEntities,
		selectedRelatedResources,
		relations,
		selectedSocialMediaItems,
	} = data;

	const personRelations = await getPersonRelations(documentId);

	return (
		<WorkingGroupDetails
			documentId={documentId}
			hasDraft={hasDraftChanges}
			isPublished={isPublished}
			personRelations={personRelations}
			relations={relations}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			selectedSocialMediaItems={selectedSocialMediaItems}
			workingGroup={workingGroup}
			publishAction={publishWorkingGroupAction}
			selectedVersion={selectedVersion}
		/>
	);
}
