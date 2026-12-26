import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { InstitutionEditForm } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/institutions/_components/institution-edit-form";
import { imageGridOptions } from "@/config/assets.config";
import { assertAuthenticated } from "@/lib/auth/session";
import { getOrganisationalUnitEditDataForAdmin } from "@/lib/data/admin-organisational-units";
import { getMediaLibraryAssets } from "@/lib/data/assets";
import { getContributionPersonOptions } from "@/lib/data/contributions";
import { getPersonRelationRoleOptions, getPersonRelations } from "@/lib/data/person-relations";
import { getUnitProjectPartnerships } from "@/lib/data/project-partners";
import { getProjectRoleOptionsForAdmin } from "@/lib/data/projects";
import { getEntityRelationOptions, getResourceRelationOptions } from "@/lib/data/relations";
import { getSocialMediaOptions } from "@/lib/data/social-media";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorEditInstitutionPageProps extends PageProps<"/[locale]/dashboard/administrator/institutions/[slug]/edit"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorEditInstitutionPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - Edit institution"),
	});

	return metadata;
}

export default async function DashboardAdministratorEditInstitutionPage(
	props: Readonly<DashboardAdministratorEditInstitutionPageProps>,
): Promise<ReactNode> {
	const { params } = props;
	const [{ slug }, { user }] = await Promise.all([params, assertAuthenticated()]);

	const [
		data,
		{ items: initialAssets },
		initialRelatedEntities,
		initialRelatedResources,
		initialSocialMedia,
		{ items: initialPersonItems, total: initialPersonTotal },
		personRelationRoleOptions,
		projectRoles,
	] = await Promise.all([
		getOrganisationalUnitEditDataForAdmin(user, { slug, unitType: "institution" }),
		getMediaLibraryAssets({ imageUrlOptions: imageGridOptions, prefix: "logos" }),
		getEntityRelationOptions(),
		getResourceRelationOptions(),
		getSocialMediaOptions(),
		getContributionPersonOptions(),
		getPersonRelationRoleOptions("institution"),
		getProjectRoleOptionsForAdmin(user),
	]);

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		unit: institution,
		relatedEntityIds,
		relatedResourceIds,
		selectedRelatedEntities,
		selectedRelatedResources,
		relations,
		selectedSocialMediaItems,
		socialMediaIds,
		unitRelationStatusOptions,
	} = data;

	const [personRelations, projectPartnerships] = await Promise.all([
		getPersonRelations(documentId),
		getUnitProjectPartnerships(documentId),
	]);

	return (
		<InstitutionEditForm
			documentId={documentId}
			hasDraftChanges={hasDraftChanges}
			initialAssets={initialAssets}
			initialRelatedEntityIds={relatedEntityIds}
			initialRelatedEntityItems={initialRelatedEntities.items}
			initialRelatedEntityTotal={initialRelatedEntities.total}
			initialRelatedResourceIds={relatedResourceIds}
			initialRelatedResourceItems={initialRelatedResources.items}
			initialRelatedResourceTotal={initialRelatedResources.total}
			initialSocialMediaIds={socialMediaIds}
			initialSocialMediaItems={initialSocialMedia.items}
			initialSocialMediaTotal={initialSocialMedia.total}
			initialPersonItems={initialPersonItems}
			initialPersonTotal={initialPersonTotal}
			institution={institution}
			isPublished={isPublished}
			personRelationRoleOptions={personRelationRoleOptions}
			personRelations={personRelations}
			projectRoles={projectRoles}
			projects={projectPartnerships.map((partnership) => {
				return {
					id: partnership.id,
					projectId: partnership.projectId,
					projectName: partnership.projectAcronym ?? partnership.projectName,
					roleId: partnership.roleId,
					roleName: partnership.roleType,
					durationStart: partnership.duration?.start ?? null,
					durationEnd: partnership.duration?.end ?? null,
				};
			})}
			relations={relations}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			selectedSocialMediaItems={selectedSocialMediaItems}
			unitRelationStatusOptions={unitRelationStatusOptions}
		/>
	);
}
