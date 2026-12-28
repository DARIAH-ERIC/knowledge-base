/* eslint-disable @typescript-eslint/explicit-module-boundary-types */

import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";

import { imageGridOptions } from "@/config/assets.config";
import { assertAdminUser } from "@/lib/data/assert-admin-user";
import { publishedEntityVersionWhere } from "@/lib/data/current-entity-version";
import {
	selectedImageColumns,
	selectedImageWith,
	toSelectedImage,
} from "@/lib/data/selected-image";
import { db } from "@/lib/db";
import { and, eq, inArray } from "@/lib/db/sql";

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

/**
 * The featured items, in order. They are stored as a list of ids, which still contains those of
 * items which have been deleted since: these are left out, because the form could not be saved with
 * them.
 */
export async function getFeaturedItemIdsForAdmin(currentUser: Pick<User, "role">) {
	assertAdminUser(currentUser);

	const siteMetadata = await db.query.siteMetadata.findFirst({
		columns: { featuredItemIds: true },
	});

	const events = siteMetadata?.featuredItemIds?.events ?? [];
	const news = siteMetadata?.featuredItemIds?.news ?? [];

	const published = await db
		.select({ id: schema.entityVersions.id })
		.from(schema.entityVersions)
		.innerJoin(schema.entityStatus, eq(schema.entityVersions.statusId, schema.entityStatus.id))
		.where(
			and(publishedEntityVersionWhere(), inArray(schema.entityVersions.id, [...events, ...news])),
		);
	const publishedIds = new Set(published.map((version) => version.id));

	return {
		featuredEventIds: events.filter((id) => publishedIds.has(id)),
		featuredNewsIds: news.filter((id) => publishedIds.has(id)),
	};
}
