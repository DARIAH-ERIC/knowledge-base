import {
	type Collection,
	type DocumentInputOf,
	HttpError,
	type ImportFailure,
	TypesenseImportError,
	createTypesenseAdminClient,
	createTypesenseIndexClient,
} from "@acdh-oeaw/typesense-lib";
import { Result } from "better-result";

import { metadata } from "../config/metadata.config";
import {
	type SearchConnectionParams,
	createClientOptions,
	describeCause,
	withRetries,
} from "./client";
import { resourcesCollection } from "./collections/resources";
import { websiteCollection } from "./collections/website";
import {
	SearchApiKeyError,
	SearchCollectionError,
	SearchDocumentDeleteError,
	SearchDocumentUpsertError,
	SearchImportError,
} from "./errors";

export type { ResourceDocument } from "./collections/resources";
export type { WebsiteDocument } from "./collections/website";

export interface CreateSearchAdminServiceParams extends SearchConnectionParams {
	/** Service id stored in the collection metadata. Only needed to create collections. */
	serviceId?: number;
}

const importBatchSize = 1000;

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export function createSearchAdminService(params: CreateSearchAdminServiceParams) {
	const { collections, serviceId } = params;

	const collectionMetadata =
		serviceId != null ? { ...metadata, service_ids: [serviceId] } : metadata;

	const options = createClientOptions(params);
	const adminClient = createTypesenseAdminClient(options);
	const indexClient = createTypesenseIndexClient(options);

	function createCollectionService<TCollection extends Collection>(
		definition: TCollection,
		name: string,
	) {
		type Document = DocumentInputOf<TCollection>;

		const documents = indexClient.collection(definition, { name });

		function createCollection(): Promise<void> {
			return indexClient.collections.create(
				{ ...definition, metadata: collectionMetadata },
				{ name },
			);
		}

		/** Returns the documents which could not be imported. */
		async function importBatch(batch: Array<Document>): Promise<ReadonlyArray<ImportFailure>> {
			try {
				await withRetries(() =>
					documents.import(batch, { action: "upsert", batchSize: importBatchSize }),
				);

				return [];
			} catch (error) {
				if (error instanceof TypesenseImportError) {
					return error.failures;
				}

				throw error;
			}
		}

		return {
			create(): Promise<Result<void, SearchCollectionError>> {
				return Result.tryPromise({
					async try() {
						if ((await indexClient.collections.retrieve(name)) == null) {
							await createCollection();
						}
					},
					catch(cause) {
						return new SearchCollectionError(describeCause(cause));
					},
				});
			},

			reset(): Promise<Result<void, SearchCollectionError>> {
				return Result.tryPromise({
					async try() {
						if ((await indexClient.collections.retrieve(name)) != null) {
							await indexClient.collections.delete(name);
						}

						await createCollection();
					},
					catch(cause) {
						return new SearchCollectionError(describeCause(cause));
					},
				});
			},

			/**
			 * Imports all valid documents, and returns an error with those which are not. The client
			 * itself stops at the first batch with an invalid document, and does not send the others in
			 * it.
			 *
			 * @see {@link https://github.com/acdh-oeaw/typesense-lib/issues/40}
			 */
			ingest(items: Array<Document>): Promise<Result<void, SearchImportError>> {
				return Result.tryPromise({
					async try() {
						if (items.length === 0) {
							throw new Error("There are no documents to import.");
						}

						const failures: Array<ImportFailure> = [];

						for (let start = 0; start < items.length; start += importBatchSize) {
							const batch = items.slice(start, start + importBatchSize);
							const batchFailures = await importBatch(batch);

							if (batchFailures.length > 0) {
								const failedIds = new Set(batchFailures.map(({ id }) => id));
								const others = batch.filter(({ id }) => !failedIds.has(id));

								failures.push(...batchFailures, ...(await importBatch(others)));
							}
						}

						if (failures.length > 0) {
							throw new TypesenseImportError(name, failures);
						}
					},
					catch(cause) {
						return new SearchImportError(describeCause(cause));
					},
				});
			},

			upsert(document: Document): Promise<Result<void, SearchDocumentUpsertError>> {
				return Result.tryPromise({
					try() {
						return withRetries(() => documents.upsert(document));
					},
					catch(cause) {
						return new SearchDocumentUpsertError(describeCause(cause));
					},
				});
			},

			/** Also succeeds when the document does not exist. */
			delete(documentId: string): Promise<Result<void, SearchDocumentDeleteError>> {
				return Result.tryPromise({
					async try() {
						try {
							await withRetries(() => documents.delete(documentId));
						} catch (error) {
							/** A missing collection is a `CollectionNotFoundError`. */
							if (!(error instanceof HttpError && error.status === 404)) {
								throw error;
							}
						}
					},
					catch(cause) {
						return new SearchDocumentDeleteError(describeCause(cause));
					},
				});
			},
		};
	}

	return {
		apiKeys: {
			create(): Promise<Result<string, SearchApiKeyError>> {
				return Result.tryPromise({
					async try() {
						const { value } = await adminClient.keys.create({
							description: "Search API key",
							actions: ["documents:export", "documents:get", "documents:search"],
							collections: [collections.resources, collections.website],
						});

						return value;
					},
					catch(cause) {
						return new SearchApiKeyError(describeCause(cause));
					},
				});
			},
		},

		collections: {
			resources: createCollectionService(resourcesCollection, collections.resources),
			website: createCollectionService(websiteCollection, collections.website),
		},
	};
}

export type SearchAdminService = ReturnType<typeof createSearchAdminService>;
