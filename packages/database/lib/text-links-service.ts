import { type SQL, type SQLWrapper, eq, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";

import type { Database, Transaction } from "./index";
import { normalizeLinkHref } from "./link-href";
import * as schema from "./schema";

/**
 * Finds links in rich text whose address was saved without a scheme, like "www.example.com", which
 * a browser reads as a page below the current one. These are the addresses the editor completes
 * when a link is applied, see {@link normalizeLinkHref}. Relative links, like "/about" or
 * "#contact", are fine.
 *
 * Addresses which have a column of their own have stricter rules, and are checked by
 * `checkWebAddresses`. Rich text in reports is not checked. Reporting only.
 */

export type TextLinkLocation =
	| "asset_caption"
	| "embed_caption"
	| "gallery_caption"
	| "hero_button"
	| "hero_caption"
	| "image_caption"
	| "main_image_caption"
	| "media_text"
	| "media_text_caption"
	| "text";

export interface TextLink {
	href: string;
	/** The linked words, or the label of a button. */
	text: string;
}

export interface TextLinkFinding extends TextLink {
	/** The address with a scheme. */
	suggestion: string;
	location: TextLinkLocation;
	/** The entity, or the asset for a caption in the media library. */
	label: string;
	entityType: string | null;
	/** Which kind of organisational unit it is. */
	unitType: string | null;
	entitySlug: string | null;
	/** Lifecycle status of the entity version (e.g. `draft`), or `null` for an asset. */
	status: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The address of a text node with a link, or of a button. */
function getHref(node: Record<string, unknown>): string | null {
	const holder =
		node.type === "buttonLink"
			? node
			: Array.isArray(node.marks)
				? (node.marks as Array<unknown>).find((mark) => isRecord(mark) && mark.type === "link")
				: null;

	if (!isRecord(holder) || !isRecord(holder.attrs)) {
		return null;
	}

	return typeof holder.attrs.href === "string" ? holder.attrs.href : null;
}

/**
 * All links and buttons with an address, including those in documents nested in attributes, like a
 * footnote, the caption of a table, or the description of a quote. Formatting splits a link into
 * several text nodes, which are one link here.
 */
export function collectTextLinks(value: unknown): Array<TextLink> {
	const links: Array<TextLink> = [];

	function visit(value: unknown): void {
		if (Array.isArray(value)) {
			let previous: TextLink | undefined;

			for (const item of value) {
				const href = isRecord(item) ? getHref(item) : null;

				if (href != null && isRecord(item) && item.type === "text") {
					const text = typeof item.text === "string" ? item.text : "";

					if (previous?.href === href) {
						previous.text += text;
					} else {
						previous = { href, text };
						links.push(previous);
					}
				} else {
					previous = undefined;
					visit(item);
				}
			}

			return;
		}

		if (!isRecord(value)) {
			return;
		}

		if (value.type === "buttonLink") {
			const href = getHref(value);
			if (href != null) {
				const label = isRecord(value.attrs) ? value.attrs.label : null;
				links.push({ href, text: typeof label === "string" ? label : "" });
			}
			return;
		}

		for (const item of Object.values(value)) {
			visit(item);
		}
	}

	visit(value);

	return links;
}

/** The buttons of a hero, which are not part of a text. */
function getHeroButtons(value: unknown): Array<TextLink> {
	const buttons = (value ?? []) as Array<{ label: string; url: string }>;

	return buttons.map(({ label, url }) => {
		return { href: url, text: label };
	});
}

interface TextColumn {
	location: TextLinkLocation;
	table: PgTable;
	/** References the content block, or the entity version. */
	id: PgColumn;
	content: PgColumn;
}

const blockColumns: ReadonlyArray<TextColumn> = [
	{
		location: "text",
		table: schema.richTextContentBlocks,
		id: schema.richTextContentBlocks.id,
		content: schema.richTextContentBlocks.content,
	},
	{
		location: "media_text",
		table: schema.mediaTextContentBlocks,
		id: schema.mediaTextContentBlocks.id,
		content: schema.mediaTextContentBlocks.content,
	},
	{
		location: "media_text_caption",
		table: schema.mediaTextContentBlocks,
		id: schema.mediaTextContentBlocks.id,
		content: schema.mediaTextContentBlocks.caption,
	},
	{
		location: "image_caption",
		table: schema.imageContentBlocks,
		id: schema.imageContentBlocks.id,
		content: schema.imageContentBlocks.caption,
	},
	{
		location: "embed_caption",
		table: schema.embedContentBlocks,
		id: schema.embedContentBlocks.id,
		content: schema.embedContentBlocks.caption,
	},
	{
		location: "hero_caption",
		table: schema.heroContentBlocks,
		id: schema.heroContentBlocks.id,
		content: schema.heroContentBlocks.caption,
	},
	{
		location: "hero_button",
		table: schema.heroContentBlocks,
		id: schema.heroContentBlocks.id,
		content: schema.heroContentBlocks.ctas,
	},
	{
		location: "gallery_caption",
		table: schema.galleryContentBlocks,
		id: schema.galleryContentBlocks.id,
		content: schema.galleryContentBlocks.caption,
	},
	{
		location: "gallery_caption",
		table: schema.galleryContentBlockItems,
		id: schema.galleryContentBlockItems.galleryContentBlockId,
		content: schema.galleryContentBlockItems.caption,
	},
];

const mainImageColumns: ReadonlyArray<TextColumn> = [
	schema.events,
	schema.fundingCalls,
	schema.impactCaseStudies,
	schema.news,
	schema.opportunities,
	schema.pages,
	schema.persons,
	schema.spotlightArticles,
].map((table) => {
	return { location: "main_image_caption", table, id: table.id, content: table.imageCaption };
});

function hasLink(content: SQLWrapper): SQL {
	return sql`${content}::text ~ '"(href|url)"'`;
}

const entityColumns = {
	entityLabel: schema.entities.label,
	entitySlug: schema.entities.slug,
	entityType: schema.entityTypes.type,
	unitType: schema.organisationalUnitTypes.type,
	status: schema.entityStatus.type,
};

export async function findTextLinksWithoutScheme(
	db: Database | Transaction,
): Promise<Array<TextLinkFinding>> {
	const findings: Array<TextLinkFinding> = [];

	function addFindings(
		content: unknown,
		meta: Omit<TextLinkFinding, keyof TextLink | "suggestion">,
	) {
		const links =
			meta.location === "hero_button" ? getHeroButtons(content) : collectTextLinks(content);

		for (const { href, text } of links) {
			const suggestion = normalizeLinkHref(href);

			if (suggestion !== href.trim()) {
				findings.push({ ...meta, href, text, suggestion });
			}
		}
	}

	/** The entity versions, with the type of an organisational unit. */
	function selectEntityVersions(content: PgColumn) {
		return db
			.select({ content, ...entityColumns })
			.from(schema.entityVersions)
			.innerJoin(schema.entities, eq(schema.entities.id, schema.entityVersions.entityId))
			.innerJoin(schema.entityTypes, eq(schema.entityTypes.id, schema.entities.typeId))
			.innerJoin(schema.entityStatus, eq(schema.entityStatus.id, schema.entityVersions.statusId))
			.leftJoin(
				schema.organisationalUnits,
				eq(schema.organisationalUnits.id, schema.entityVersions.id),
			)
			.leftJoin(
				schema.organisationalUnitTypes,
				eq(schema.organisationalUnitTypes.id, schema.organisationalUnits.typeId),
			);
	}

	async function addEntityFindings(
		location: TextLinkLocation,
		query: PromiseLike<
			Array<{
				content: unknown;
				entityLabel: string | null;
				entitySlug: string;
				entityType: string;
				unitType: string | null;
				status: string;
			}>
		>,
	) {
		for (const { content, entityLabel, ...entity } of await query) {
			addFindings(content, { location, label: entityLabel ?? entity.entitySlug, ...entity });
		}
	}

	for (const { location, table, id, content } of blockColumns) {
		await addEntityFindings(
			location,
			selectEntityVersions(content)
				.innerJoin(schema.fields, eq(schema.fields.entityVersionId, schema.entityVersions.id))
				.innerJoin(schema.contentBlocks, eq(schema.contentBlocks.fieldId, schema.fields.id))
				.innerJoin(table, eq(id, schema.contentBlocks.id))
				.where(hasLink(content)),
		);
	}

	for (const { location, table, id, content } of mainImageColumns) {
		await addEntityFindings(
			location,
			selectEntityVersions(content)
				.innerJoin(table, eq(id, schema.entityVersions.id))
				.where(hasLink(content)),
		);
	}

	const assets = await db
		.select({ content: schema.assets.caption, label: schema.assets.label })
		.from(schema.assets)
		.where(hasLink(schema.assets.caption));

	for (const { content, label } of assets) {
		addFindings(content, {
			location: "asset_caption",
			label,
			entityType: null,
			unitType: null,
			entitySlug: null,
			status: null,
		});
	}

	return findings.toSorted(
		(a, b) =>
			(a.entityType ?? "").localeCompare(b.entityType ?? "") ||
			a.label.localeCompare(b.label) ||
			(a.status ?? "").localeCompare(b.status ?? "") ||
			a.href.localeCompare(b.href),
	);
}
