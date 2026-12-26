/* eslint-disable @typescript-eslint/explicit-module-boundary-types */
import type { User } from "@dariah-eric/auth";

import { imageGridOptions } from "@/config/assets.config";
import {
	getEntityContentBlocks,
	resolvePlaceholderValuesInContentBlocks,
} from "@/lib/content-blocks-service";
import {
	type DetailsParams,
	getDetailsVersionForAdmin,
	getEditVersionForAdmin,
} from "@/lib/data/admin-document-versions";
import {
	getEntityRelationOptionsByIds,
	getEntityRelations,
	getResourceRelationOptionsByIds,
} from "@/lib/data/relations";
import {
	selectedImageColumns,
	selectedImageWith,
	toSelectedImage,
} from "@/lib/data/selected-image";
import { getSocialMediaOptionsByIds } from "@/lib/data/social-media";
import { getUnitRelationStatusOptions, getUnitRelations } from "@/lib/data/unit-relations";
import { db } from "@/lib/db";

type ManagedOrganisationalUnitType =
	| "country"
	| "eric"
	| "governance_body"
	| "institution"
	| "national_consortium"
	| "working_group";

async function getOrganisationalUnitBySlug(
	unitType: ManagedOrganisationalUnitType,
	slug: string,
	versionId?: string,
) {
	return db.query.organisationalUnits.findFirst({
		where:
			versionId != null
				? { id: versionId, type: { type: unitType } }
				: {
						type: { type: unitType },
						entityVersion: { entity: { slug } },
					},
		columns: {
			acronym: true,
			email: true,
			id: true,
			mailingList: true,
			name: true,
			ror: true,
			sshocMarketplaceActorId: true,
			summary: true,
		},
		with: {
			entityVersion: {
				columns: { id: true },
				with: {
					entity: {
						columns: {
							id: true,
							slug: true,
						},
					},
				},
			},
			image: {
				columns: selectedImageColumns,
				with: selectedImageWith,
			},
		},
	});
}

interface OrganisationalUnitParams {
	slug: string;
	unitType: ManagedOrganisationalUnitType;
}

function withSelectedImage<
	T extends { image: Parameters<typeof toSelectedImage>[0] | null | undefined },
>(unit: T) {
	return {
		...unit,
		image: unit.image != null ? toSelectedImage(unit.image, imageGridOptions) : null,
	};
}

export async function getOrganisationalUnitDetailsForAdmin(
	currentUser: Pick<User, "role">,
	params: OrganisationalUnitParams & DetailsParams,
) {
	const version = await getDetailsVersionForAdmin(currentUser, {
		entityType: "organisational_units",
		...params,
	});

	if (version == null) {
		return null;
	}

	const data = await getOrganisationalUnitEditData({ ...params, versionId: version.versionId });

	if (data == null) {
		return null;
	}

	const descriptionContentBlocks = await resolvePlaceholderValuesInContentBlocks(
		data.unit.descriptionContentBlocks,
	);

	return {
		...version,
		...data,
		unit: { ...withSelectedImage(data.unit), descriptionContentBlocks },
	};
}

/** Creates the draft to edit when the unit has none yet. */
export async function getOrganisationalUnitEditDataForAdmin(
	currentUser: Pick<User, "role">,
	params: OrganisationalUnitParams,
) {
	const version = await getEditVersionForAdmin(currentUser, {
		entityType: "organisational_units",
		...params,
	});

	if (version == null) {
		return null;
	}

	const data = await getOrganisationalUnitEditData({ ...params, versionId: version.versionId });

	if (data == null) {
		return null;
	}

	return { ...version, ...data, unit: withSelectedImage(data.unit) };
}

/** Caller must perform its own page-level authorisation before using this data loader. */
export async function getOrganisationalUnitEditData(params: {
	slug: string;
	unitType: ManagedOrganisationalUnitType;
	versionId?: string;
	publishedVersionId?: string | null;
}) {
	const { slug, unitType, versionId } = params;

	const unit = await getOrganisationalUnitBySlug(unitType, slug, versionId);

	if (unit == null) {
		return null;
	}

	const documentId = unit.entityVersion.entity.id;
	const [
		descriptionContentBlocks,
		relationIds,
		relations,
		socialMediaRows,
		unitRelationStatusOptions,
	] = await Promise.all([
		getEntityContentBlocks(unit.id, "description"),
		getEntityRelations(documentId),
		getUnitRelations(documentId),
		db.query.organisationalUnitsToSocialMedia.findMany({
			where: { organisationalUnitId: unit.id },
			orderBy: { position: "asc" },
			columns: { socialMediaId: true },
		}),
		getUnitRelationStatusOptions(unitType),
	]);

	const { relatedEntityIds, relatedResourceIds } = relationIds;
	const socialMediaIds = socialMediaRows.map((row) => row.socialMediaId);
	const [selectedRelatedEntities, selectedRelatedResources, selectedSocialMediaItems] =
		await Promise.all([
			getEntityRelationOptionsByIds(relatedEntityIds),
			getResourceRelationOptionsByIds(relatedResourceIds),
			getSocialMediaOptionsByIds(socialMediaIds),
		]);

	return {
		relations,
		relatedEntityIds,
		relatedResourceIds,
		selectedSocialMediaItems,
		socialMediaIds,
		selectedRelatedEntities,
		selectedRelatedResources,
		unit: {
			...unit,
			descriptionContentBlocks,
		},
		unitRelationStatusOptions,
	};
}
