import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { CountryDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/countries/_components/country-details";
import { publishCountryAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/countries/_lib/publish-country.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getOrganisationalUnitDetailsForAdmin } from "@/lib/data/admin-organisational-units";
import { getPersonRelations } from "@/lib/data/person-relations";
import { getEricInstitutionsForCountry, getReverseUnitRelations } from "@/lib/data/unit-relations";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorCountryDetailsPageProps extends PageProps<"/[locale]/dashboard/administrator/countries/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorCountryDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - View country"),
	});

	return metadata;
}

export default async function DashboardAdministratorCountryDetailsPage(
	props: Readonly<DashboardAdministratorCountryDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getOrganisationalUnitDetailsForAdmin(user, {
		slug,
		unitType: "country",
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
		unit: country,
		selectedRelatedEntities,
		selectedRelatedResources,
		relations,
		selectedSocialMediaItems,
	} = data;

	const [personRelations, ericInstitutions, nationalConsortia] = await Promise.all([
		getPersonRelations(documentId),
		getEricInstitutionsForCountry(documentId),
		getReverseUnitRelations(documentId, { sourceUnitType: "national_consortium" }),
	]);

	return (
		<CountryDetails
			country={country}
			documentId={documentId}
			ericInstitutions={ericInstitutions}
			hasDraft={hasDraftChanges}
			isPublished={isPublished}
			nationalConsortia={nationalConsortia}
			personRelations={personRelations}
			relations={relations}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			selectedSocialMediaItems={selectedSocialMediaItems}
			publishAction={publishCountryAction}
			selectedVersion={selectedVersion}
		/>
	);
}
