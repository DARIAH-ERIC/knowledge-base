import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { NationalConsortiumEditForm } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/national-consortia/_components/national-consortium-edit-form";
import { imageGridOptions } from "@/config/assets.config";
import { assertAuthenticated } from "@/lib/auth/session";
import { getOrganisationalUnitEditDataForAdmin } from "@/lib/data/admin-organisational-units";
import { getMediaLibraryAssets } from "@/lib/data/assets";
import { getEntityRelationOptions, getResourceRelationOptions } from "@/lib/data/relations";
import { getSocialMediaOptions } from "@/lib/data/social-media";
import {
	getReverseUnitRelationStatusOptions,
	getReverseUnitRelations,
} from "@/lib/data/unit-relations";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorEditNationalConsortiumPageProps extends PageProps<"/[locale]/dashboard/administrator/national-consortia/[slug]/edit"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorEditNationalConsortiumPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - Edit national consortium"),
	});

	return metadata;
}

export default async function DashboardAdministratorEditNationalConsortiumPage(
	props: Readonly<DashboardAdministratorEditNationalConsortiumPageProps>,
): Promise<ReactNode> {
	const { params } = props;
	const [{ slug }, { user }] = await Promise.all([params, assertAuthenticated()]);

	const [
		data,
		{ items: initialAssets },
		initialRelatedEntities,
		initialRelatedResources,
		initialSocialMedia,
		memberInstitutionStatusOptions,
	] = await Promise.all([
		getOrganisationalUnitEditDataForAdmin(user, { slug, unitType: "national_consortium" }),
		getMediaLibraryAssets({ imageUrlOptions: imageGridOptions, prefix: "logos" }),
		getEntityRelationOptions(),
		getResourceRelationOptions(),
		getSocialMediaOptions(),
		getReverseUnitRelationStatusOptions("national_consortium", "institution"),
	]);

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		unit: nationalConsortium,
		relatedEntityIds,
		relatedResourceIds,
		selectedRelatedEntities,
		selectedRelatedResources,
		relations,
		selectedSocialMediaItems,
		socialMediaIds,
		unitRelationStatusOptions,
	} = data;

	const memberInstitutions = await getReverseUnitRelations(documentId, {
		sourceUnitType: "institution",
	});

	return (
		<NationalConsortiumEditForm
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
			isPublished={isPublished}
			memberInstitutions={memberInstitutions}
			memberInstitutionStatusOptions={memberInstitutionStatusOptions}
			nationalConsortium={nationalConsortium}
			relations={relations}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			selectedSocialMediaItems={selectedSocialMediaItems}
			unitRelationStatusOptions={unitRelationStatusOptions}
		/>
	);
}
