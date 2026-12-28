import type { Database, Transaction } from "./index";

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

export function collectTextLinks(_value: unknown): Array<TextLink> {
	return [];
}

export function findTextLinksWithoutScheme(
	_db: Database | Transaction,
): Promise<Array<TextLinkFinding>> {
	return Promise.resolve([]);
}
