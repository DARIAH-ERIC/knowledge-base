/* eslint-disable @typescript-eslint/explicit-module-boundary-types */

import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";

import { can } from "@/lib/auth/permissions";
import { assertAdminUser } from "@/lib/data/assert-admin-user";
import { db } from "@/lib/db";
import { matchesAllTerms } from "@/lib/db/search";
import { count, desc, eq, inArray } from "@/lib/db/sql";
import { getSocialMediaTypeLabel } from "@/lib/social-media-type-label";

export interface SocialMediaOption {
	id: string;
	name: string;
	description: string;
	/** Human-readable account type label (e.g. "Bluesky", "Website"). */
	type: string;
}

/** The values of a record, for editing it in a dialog. Dates are `YYYY-MM-DD`. */
export interface EditableSocialMediaRecord {
	name: string;
	url: string;
	type: (typeof schema.socialMediaTypesEnum)[number];
	durationStart: string | null;
	durationEnd: string | null;
}

/** An account linked to an entity, as listed in the social media section of its form. */
export interface SelectedSocialMediaItem {
	id: string;
	name: string;
	description?: string;
	type?: string;
	/** Set only when the user may edit and delete the record itself, not just its link. */
	editableRecord?: EditableSocialMediaRecord;
}

export type SocialMediaSort = "name" | "type";

interface GetSocialMediaParams {
	limit: number;
	offset: number;
	q?: string;
	sort?: SocialMediaSort;
	dir?: "asc" | "desc";
}

export interface SocialMediaResult {
	data: Array<
		Pick<schema.SocialMedia, "id" | "name" | "url"> & {
			type: Pick<schema.SocialMediaType, "type">;
		}
	>;
	limit: number;
	offset: number;
	total: number;
}

interface GetSocialMediaOptionsParams {
	limit?: number;
	offset?: number;
	q?: string;
}

export async function getSocialMedia(
	params: Readonly<GetSocialMediaParams>,
): Promise<SocialMediaResult> {
	const { limit, offset, q, sort = "name", dir = "asc" } = params;
	const query = q?.trim();
	const where = matchesAllTerms(query, schema.socialMedia.name, schema.socialMedia.url);
	// Ties on the sorted column are broken by name, then id: without a total order postgres is
	// free to return tied rows differently per query, so a row can appear on two paginated pages
	// -- or on none.
	const orderBy = [
		sort === "type"
			? dir === "asc"
				? schema.socialMediaTypes.type
				: desc(schema.socialMediaTypes.type)
			: dir === "asc"
				? schema.socialMedia.name
				: desc(schema.socialMedia.name),
		schema.socialMedia.name,
		schema.socialMedia.id,
	];

	const [rows, aggregate] = await Promise.all([
		db
			.select({
				id: schema.socialMedia.id,
				name: schema.socialMedia.name,
				type: schema.socialMediaTypes.type,
				url: schema.socialMedia.url,
			})
			.from(schema.socialMedia)
			.innerJoin(schema.socialMediaTypes, eq(schema.socialMedia.typeId, schema.socialMediaTypes.id))
			.where(where)
			.orderBy(...orderBy)
			.limit(limit)
			.offset(offset),
		db.select({ total: count() }).from(schema.socialMedia).where(where),
	]);

	return {
		data: rows.map((row) => {
			return {
				id: row.id,
				name: row.name,
				type: { type: row.type },
				url: row.url,
			};
		}),
		limit,
		offset,
		total: aggregate.at(0)?.total ?? 0,
	};
}

export async function getSocialMediaForAdmin(
	currentUser: Pick<User, "role">,
	params: Readonly<GetSocialMediaParams>,
): Promise<SocialMediaResult> {
	assertAdminUser(currentUser);

	return getSocialMedia(params);
}

export async function getSocialMediaByIdForAdmin(currentUser: Pick<User, "role">, id: string) {
	assertAdminUser(currentUser);

	return db.query.socialMedia.findFirst({
		where: { id },
		columns: { id: true, name: true, url: true, duration: true },
		with: { type: { columns: { type: true } } },
	});
}

export async function getSocialMediaOptions(
	params: GetSocialMediaOptionsParams = {},
): Promise<{ items: Array<SocialMediaOption>; total: number }> {
	const { limit = 20, offset = 0, q } = params;
	const query = q?.trim();
	const where = matchesAllTerms(query, schema.socialMedia.name, schema.socialMedia.url);

	const [rows, aggregate] = await Promise.all([
		db
			.select({
				id: schema.socialMedia.id,
				name: schema.socialMedia.name,
				type: schema.socialMediaTypes.type,
				url: schema.socialMedia.url,
			})
			.from(schema.socialMedia)
			.innerJoin(schema.socialMediaTypes, eq(schema.socialMedia.typeId, schema.socialMediaTypes.id))
			.where(where)
			.orderBy(schema.socialMedia.name, schema.socialMedia.id)
			.limit(limit)
			.offset(offset),
		db.select({ total: count() }).from(schema.socialMedia).where(where),
	]);

	return {
		items: rows.map((row) => {
			const typeLabel = getSocialMediaTypeLabel(row.type);
			return {
				description: `${typeLabel} · ${row.url}`,
				id: row.id,
				name: row.name,
				type: typeLabel,
			};
		}),
		total: aggregate.at(0)?.total ?? 0,
	};
}

export async function getSocialMediaOptionsByIds(ids: ReadonlyArray<string>) {
	if (ids.length === 0) {
		return [];
	}

	const rows = await db
		.select({
			id: schema.socialMedia.id,
			name: schema.socialMedia.name,
			type: schema.socialMediaTypes.type,
			url: schema.socialMedia.url,
		})
		.from(schema.socialMedia)
		.innerJoin(schema.socialMediaTypes, eq(schema.socialMedia.typeId, schema.socialMediaTypes.id))
		.where(inArray(schema.socialMedia.id, [...ids]));

	const itemById = new Map(
		rows.map(
			(row) =>
				[
					row.id,
					{
						description: `${getSocialMediaTypeLabel(row.type)} · ${row.url}`,
						id: row.id,
						name: row.name,
						type: getSocialMediaTypeLabel(row.type),
						url: row.url,
					},
				] as const,
		),
	);

	return ids.flatMap((id) => {
		const item = itemById.get(id);
		return item != null ? [item] : [];
	});
}

function toDateString(date: Date | undefined): string | null {
	return date?.toISOString().slice(0, 10) ?? null;
}

/** Adds the values of the records which the user may edit themselves, for delegated forms. */
export async function addEditableSocialMediaRecords(
	user: User,
	items: ReadonlyArray<SelectedSocialMediaItem>,
): Promise<Array<SelectedSocialMediaItem>> {
	const checks = await Promise.all(
		items.map(async (item) =>
			(await can(user, "update", { type: "social_media", id: item.id })) ? [item.id] : [],
		),
	);
	const editableIds = checks.flat();
	if (editableIds.length === 0) {
		return [...items];
	}

	const rows = await db.query.socialMedia.findMany({
		where: { id: { in: editableIds } },
		columns: { id: true, name: true, url: true, duration: true },
		with: { type: { columns: { type: true } } },
	});
	const rowById = new Map(rows.map((row) => [row.id, row] as const));

	return items.map((item) => {
		const row = rowById.get(item.id);
		if (row == null) {
			return item;
		}
		return {
			...item,
			editableRecord: {
				name: row.name,
				url: row.url,
				type: row.type.type,
				durationStart: toDateString(row.duration?.start),
				durationEnd: toDateString(row.duration?.end),
			},
		};
	});
}
