import {
	type DocumentOf,
	type QueryField,
	type SortField,
	defineCollection,
} from "@acdh-oeaw/typesense-lib";
import * as v from "valibot";

import type { SearchCollectionParams, SearchItem, SearchResult } from "../search";

export const resourceSources = [
	"dariah-campus",
	"episciences",
	"hal",
	"open-aire",
	"ssh-open-marketplace",
	"zenodo",
	"zotero",
] as const;
export type ResourceSource = (typeof resourceSources)[number];

export const resourceTypes = [
	"publication",
	"service",
	"software",
	"training-material",
	"workflow",
] as const;
export type ResourceType = (typeof resourceTypes)[number];

export const resourceServiceKinds = ["community", "core"] as const;
export type ResourceServiceKind = (typeof resourceServiceKinds)[number];

/**
 * Typesense leaves out fields which are `null`, so search results get the `null` from here. The
 * client only adds it for indexed fields.
 */
function nullable<const Schema extends v.GenericSchema>(schema: Schema) {
	return v.nullish(schema, null);
}

/** The lists are always written, but the fields are optional in the collections on the server. */
function list() {
	return v.nullish(v.array(v.string()), []);
}

const base = {
	id: v.string(),
	source_id: v.string(),
	source_updated_at: v.nullish(v.pipe(v.number(), v.integer())),
	imported_at: v.pipe(v.number(), v.integer()),
	label: v.string(),
	description: v.string(),
	keywords: v.array(v.string()),
	/** Link to the resource's details page on the ingest source (e.g. its sshoc or zenodo page). */
	source_url: nullable(v.string()),
	links: v.array(v.string()),
	national_consortia: list(),
	working_groups: list(),
	institutions: list(),
};

const withoutPublicationDetails = {
	upstream_sources: nullable(v.null()),
	authors: nullable(v.null()),
	year: nullable(v.null()),
	pid: nullable(v.null()),
};

const publicationDetails = {
	year: nullable(v.pipe(v.number(), v.integer())),
	pid: nullable(v.string()),
};

export const resourcesCollection = defineCollection({
	name: "resources",
	documentSchema: v.variant("type", [
		v.object({
			...base,
			...publicationDetails,
			type: v.literal("publication"),
			kind: nullable(v.string()),
			source: v.picklist(["episciences", "hal", "open-aire", "zenodo", "zotero"]),
			upstream_sources: nullable(v.array(v.string())),
			authors: v.array(v.string()),
		}),
		v.object({
			...base,
			...withoutPublicationDetails,
			type: v.literal("service"),
			kind: v.picklist(resourceServiceKinds),
			source: v.literal("ssh-open-marketplace"),
		}),
		v.object({
			...base,
			...withoutPublicationDetails,
			type: v.literal("software"),
			kind: nullable(v.null()),
			source: v.literal("ssh-open-marketplace"),
		}),
		v.object({
			...base,
			...publicationDetails,
			type: v.literal("training-material"),
			kind: nullable(v.null()),
			source: v.picklist(["dariah-campus", "ssh-open-marketplace"]),
			upstream_sources: list(),
			authors: nullable(v.array(v.string())),
		}),
		v.object({
			...base,
			...withoutPublicationDetails,
			type: v.literal("workflow"),
			kind: nullable(v.null()),
			source: v.literal("ssh-open-marketplace"),
		}),
	]),
	fields: {
		source: { facet: true },
		source_updated_at: {},
		national_consortia: { facet: true },
		working_groups: { facet: true },
		institutions: { facet: true },
		upstream_sources: { facet: true },
		type: { facet: true },
		label: { sort: true },
		description: {},
		keywords: { facet: true },
		year: { type: "int32", facet: true },
	},
});

export type ResourceDocument = DocumentOf<typeof resourcesCollection>;

type ResourceFields = (typeof resourcesCollection)["fields"];

export type SearchResourcesParams = SearchCollectionParams<
	QueryField<ResourceFields>,
	SortField<ResourceFields>
>;
export type ResourceItem = SearchItem<ResourceDocument>;
export type ResourceSearchResult = SearchResult<ResourceDocument>;
