/* eslint-disable @typescript-eslint/explicit-module-boundary-types */

import type { User } from "@dariah-eric/auth";

import { imageGridOptions } from "@/config/assets.config";
import { assertAdminUser } from "@/lib/data/assert-admin-user";
import {
	selectedImageColumns,
	selectedImageWith,
	toSelectedImage,
} from "@/lib/data/selected-image";
import { db } from "@/lib/db";

export async function getSiteMetadataForAdmin(currentUser: Pick<User, "role">) {
	assertAdminUser(currentUser);

	const siteMetadata = await db.query.siteMetadata.findFirst({
		columns: {
			name: true,
			shortName: true,
			description: true,
			ogTitle: true,
			ogDescription: true,
		},
		with: {
			ogImage: { columns: selectedImageColumns, with: selectedImageWith },
		},
	});

	if (siteMetadata == null) {
		return null;
	}

	const { ogImage } = siteMetadata;

	return {
		...siteMetadata,
		ogImage: ogImage != null ? toSelectedImage(ogImage, imageGridOptions) : null,
	};
}

export async function getFeaturedItemIdsForAdmin(currentUser: Pick<User, "role">) {
	assertAdminUser(currentUser);

	const siteMetadata = await db.query.siteMetadata.findFirst({
		columns: { featuredItemIds: true },
	});

	return {
		featuredEventIds: siteMetadata?.featuredItemIds?.events ?? [],
		featuredNewsIds: siteMetadata?.featuredItemIds?.news ?? [],
	};
}
