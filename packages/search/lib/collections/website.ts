import {
	type DocumentOf,
	type QueryField,
	type SortField,
	defineCollection,
} from "@acdh-oeaw/typesense-lib";
import * as v from "valibot";

import type { SearchCollectionParams, SearchItem, SearchResult } from "../search";
import { resourceSources, resourceTypes } from "./resources";

export const websiteEntityTypes = [
	"country",
	"document-or-policy",
	"event",
	"funding-call",
	"governance-body",
	"impact-case-study",
	"institution",
	"national-consortium",
	"news-item",
	"opportunity",
	"page",
	"person",
	"project",
	"spotlight-article",
	"working-group",
] as const;
export type WebsiteEntityType = (typeof websiteEntityTypes)[number];

export const websiteEntitySources = ["dariah-knowledge-base"] as const;
export type WebsiteEntitySource = (typeof websiteEntitySources)[number];

export const websiteCollection = defineCollection({
	name: "website",
	documentSchema: v.object({
		id: v.string(),
		kind: v.picklist(["entity", "resource"]),
		source: v.picklist([...websiteEntitySources, ...resourceSources]),
		source_id: v.string(),
		// The knowledge-base document (entity) a document was derived from. Indexed so incremental
		// sync can enumerate every document belonging to an entity — an entity may own more than one
		// (e.g. an institution has one document per country it is located in). Only set on entity
		// documents; resource documents have no knowledge-base entity behind them.
		entity_id: v.nullish(v.string()),
		source_updated_at: v.nullish(v.pipe(v.number(), v.integer())),
		imported_at: v.pipe(v.number(), v.integer()),
		type: v.picklist([...websiteEntityTypes, ...resourceTypes]),
		label: v.string(),
		description: v.string(),
		link: v.nullish(v.string()),
	}),
	fields: {
		source: { facet: true },
		entity_id: {},
		source_updated_at: {},
		type: { facet: true },
		label: { sort: true },
		description: {},
	},
});

export type WebsiteDocument = DocumentOf<typeof websiteCollection>;

export interface WebsiteEntityDocument extends WebsiteDocument {
	kind: "entity";
	entity_id: string;
	source: WebsiteEntitySource;
	type: WebsiteEntityType;
}

type WebsiteFields = (typeof websiteCollection)["fields"];

export type SearchWebsiteParams = SearchCollectionParams<
	QueryField<WebsiteFields>,
	SortField<WebsiteFields>
>;
export type WebsiteItem = SearchItem<WebsiteDocument>;
export type WebsiteSearchResult = SearchResult<WebsiteDocument>;
