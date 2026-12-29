import { log } from "@acdh-oeaw/lib";
import {
	type CollectionOf,
	type DocumentOf,
	type DocumentSchema,
	type Fields,
	type QueryField,
	type SortField,
	createTypesenseIndexClient,
	createTypesenseSearchClient,
	defineCollection,
} from "@acdh-oeaw/typesense-lib";
import { Result } from "better-result";
import * as v from "valibot";

import {
	type SearchConnectionParams,
	createClientOptions,
	describeCause,
	withRetries,
} from "./client";
import { resourcesCollection } from "./collections/resources";
import { websiteCollection } from "./collections/website";
import { SearchError } from "./errors";
import type { SearchCollectionParams, SearchResult } from "./search";

export type {
	ResourceDocument,
	ResourceItem,
	ResourceSearchResult,
	SearchResourcesParams,
} from "./collections/resources";
export { resourceServiceKinds, resourceSources, resourceTypes } from "./collections/resources";
export type {
	SearchWebsiteParams,
	WebsiteDocument,
	WebsiteEntityDocument,
	WebsiteItem,
	WebsiteSearchResult,
} from "./collections/website";
export { websiteEntityTypes } from "./collections/website";
export type { SearchNode } from "./client";
export type {
	SearchCollectionParams,
	SearchItem,
	SearchPagination,
	SearchResult,
	SearchSort,
} from "./search";

export interface SearchServiceConfig {
	/** How long typesense may respond to the same search with the same result. Not at all by default. */
	cacheSearchResultsForSeconds?: number;
}

export interface CreateSearchServiceParams extends SearchConnectionParams {
	config?: SearchServiceConfig;
}

/**
 * For reading only the ids of a collection. The client cannot select fields of documents whose
 * schema is a union, like that of resources.
 */
const idsCollection = defineCollection({
	name: "ids",
	documentSchema: v.object({ id: v.string() }),
	fields: {},
});

const attemptTimeout = 5000;
const retries = 3;

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function createSearchService(params: CreateSearchServiceParams) {
	const { collections, config } = params;

	const options = createClientOptions(params);
	const indexClient = createTypesenseIndexClient(options);
	const searchClient = createTypesenseSearchClient({
		...options,
		attemptTimeout,
		retries,
		timeout: attemptTimeout * (retries + 1),
		/** One document which was written by another version of the app must not fail the whole search. */
		onInvalidDocument({ collection, error, id }) {
			log.error("Left out a search document with an unexpected shape.", {
				collection,
				documentId: id,
				issues: error.issues.map((issue) => issue.message),
			});
		},
	});

	const cacheTtl = config?.cacheSearchResultsForSeconds;
	const additionalParams = cacheTtl != null ? { use_cache: true, cache_ttl: cacheTtl } : undefined;

	function createCollectionService<TSchema extends DocumentSchema, TFields extends Fields>(
		definition: CollectionOf<TSchema, TFields>,
		name: string,
	) {
		type Document = DocumentOf<CollectionOf<TSchema, TFields>>;

		return {
			search(
				searchParams: SearchCollectionParams<QueryField<TFields>, SortField<TFields>>,
			): Promise<Result<SearchResult<Document>, SearchError>> {
				const { filterBy, page = 1, perPage = 20, query, queryBy, sortBy } = searchParams;

				return Result.tryPromise({
					async try() {
						const { found, hits } = await searchClient.collection(definition, { name }).search({
							q: query,
							queryBy: queryBy ?? definition.queryFields,
							filterBy: filterBy != null ? (f) => f.raw(filterBy) : undefined,
							sortBy: sortBy?.map(({ field, direction }) => {
								return { field, order: direction };
							}),
							page,
							perPage,
							additionalParams,
						});

						return {
							items: hits.map(({ document }) => {
								return { document };
							}),
							pagination: { page, perPage, total: found, totalPages: Math.ceil(found / perPage) },
						};
					},
					catch(cause) {
						return new SearchError(describeCause(cause));
					},
				});
			},

			/**
			 * The ids of all documents which match the filter, also of those with an unexpected shape, so
			 * that they can be deleted. Needs an api key with the action `documents:export`.
			 */
			getIds(filterBy: string): Promise<Result<Set<string>, SearchError>> {
				return Result.tryPromise({
					try() {
						return withRetries(async () => {
							const ids = new Set<string>();

							for await (const { id } of indexClient
								.collection(idsCollection, { name })
								.export({ filterBy: (f) => f.raw(filterBy), includeFields: ["id"] })) {
								ids.add(id);
							}

							return ids;
						});
					},
					catch(cause) {
						return new SearchError(describeCause(cause));
					},
				});
			},
		};
	}

	return {
		collections: {
			resources: createCollectionService(resourcesCollection, collections.resources),
			website: createCollectionService(websiteCollection, collections.website),
		},
	};
}

export type SearchService = ReturnType<typeof createSearchService>;
