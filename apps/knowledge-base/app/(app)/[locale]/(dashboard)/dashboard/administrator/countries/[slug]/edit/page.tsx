import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { CountryEditForm } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/countries/_components/country-edit-form";
import { imageGridOptions } from "@/config/assets.config";
import { assertAuthenticated } from "@/lib/auth/session";
import { getOrganisationalUnitEditDataForAdmin } from "@/lib/data/admin-organisational-units";
import { getMediaLibraryAssets } from "@/lib/data/assets";
import { getContributionPersonOptions } from "@/lib/data/contributions";
import { getPersonRelationRoleOptions, getPersonRelations } from "@/lib/data/person-relations";
import { getEntityRelationOptions, getResourceRelationOptions } from "@/lib/data/relations";
import { getSocialMediaOptions } from "@/lib/data/social-media";
import {
	getDariahEricDocumentId,
	getEricInstitutionsForCountry,
	getReverseUnitRelationStatusOptions,
} from "@/lib/data/unit-relations";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorEditCountryPageProps extends PageProps<"/[locale]/dashboard/administrator/countries/[slug]/edit"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorEditCountryPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - Edit country"),
	});

	return metadata;
}

export default async function DashboardAdministratorEditCountryPage(
	props: Readonly<DashboardAdministratorEditCountryPageProps>,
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
		ericDocumentId,
		ericInstitutionStatusOptions,
	] = await Promise.all([
		getOrganisationalUnitEditDataForAdmin(user, { slug, unitType: "country" }),
		getMediaLibraryAssets({ imageUrlOptions: imageGridOptions, prefix: "logos" }),
		getEntityRelationOptions(),
		getResourceRelationOptions(),
		getSocialMediaOptions(),
		getContributionPersonOptions(),
		getPersonRelationRoleOptions("country"),
		getDariahEricDocumentId(),
		getReverseUnitRelationStatusOptions("eric", "institution"),
	]);

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		unit: country,
		relatedEntityIds,
		relatedResourceIds,
		selectedRelatedEntities,
		selectedRelatedResources,
		relations,
		selectedSocialMediaItems,
		socialMediaIds,
		unitRelationStatusOptions,
	} = data;

	const [personRelations, ericInstitutions] = await Promise.all([
		getPersonRelations(documentId),
		getEricInstitutionsForCountry(documentId),
	]);

	// The four ERIC representation relations are stored as `institution -> ERIC` edges; surface them
	// on the country as the reverse-relation section's source units, scoped to this country.
	const ericInstitutionRelations = ericInstitutions.map((institution) => {
		return {
			id: institution.id,
			statusId: institution.statusId,
			statusType: institution.statusType,
			unitDocumentId: institution.institutionId,
			unitName: institution.institutionName,
			unitSlug: institution.institutionSlug,
			unitType: institution.institutionType,
			unitIsDraft: institution.institutionIsDraft,
			duration: institution.duration,
			description: institution.description,
		};
	});

	return (
		<CountryEditForm
			country={country}
			documentId={documentId}
			ericDocumentId={ericDocumentId}
			ericInstitutionRelations={ericInstitutionRelations}
			ericInstitutionStatusOptions={ericInstitutionStatusOptions}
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
			initialPersonItems={initialPersonItems}
			initialPersonTotal={initialPersonTotal}
			personRelationRoleOptions={personRelationRoleOptions}
			personRelations={personRelations}
			relations={relations}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			selectedSocialMediaItems={selectedSocialMediaItems}
			unitRelationStatusOptions={unitRelationStatusOptions}
		/>
	);
}
