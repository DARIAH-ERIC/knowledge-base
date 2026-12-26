import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { EricEditForm } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/eric/_components/eric-edit-form";
import { imageGridOptions } from "@/config/assets.config";
import { assertAuthenticated } from "@/lib/auth/session";
import { getOrganisationalUnitEditDataForAdmin } from "@/lib/data/admin-organisational-units";
import { getMediaLibraryAssets } from "@/lib/data/assets";
import { getEricReverseRelationGroups } from "@/lib/data/eric";
import { getEntityRelationOptions, getResourceRelationOptions } from "@/lib/data/relations";
import { getSocialMediaOptions } from "@/lib/data/social-media";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardAdministratorEditEricPageProps extends PageProps<"/[locale]/dashboard/administrator/eric/[slug]/edit"> {}

export async function generateMetadata(
	_props: Readonly<DashboardAdministratorEditEricPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Administrator dashboard - Edit DARIAH ERIC"),
	});

	return metadata;
}

export default async function DashboardAdministratorEditEricPage(
	props: Readonly<DashboardAdministratorEditEricPageProps>,
): Promise<ReactNode> {
	const { params } = props;
	const [{ slug }, { user }] = await Promise.all([params, assertAuthenticated()]);

	const [
		data,
		{ items: initialAssets },
		initialRelatedEntities,
		initialRelatedResources,
		initialSocialMedia,
	] = await Promise.all([
		getOrganisationalUnitEditDataForAdmin(user, { slug, unitType: "eric" }),
		getMediaLibraryAssets({ imageUrlOptions: imageGridOptions, prefix: "logos" }),
		getEntityRelationOptions(),
		getResourceRelationOptions(),
		getSocialMediaOptions(),
	]);

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		unit: eric,
		relatedEntityIds,
		relatedResourceIds,
		selectedRelatedEntities,
		selectedRelatedResources,
		selectedSocialMediaItems,
		socialMediaIds,
	} = data;

	const reverseRelationGroups = await getEricReverseRelationGroups(documentId);

	return (
		<EricEditForm
			documentId={documentId}
			eric={eric}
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
			reverseRelationGroups={reverseRelationGroups}
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			selectedSocialMediaItems={selectedSocialMediaItems}
		/>
	);
}
