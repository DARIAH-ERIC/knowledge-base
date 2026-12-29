import {
	type Collection,
	type DocumentInputOf,
	type ImportFailure,
	TypesenseImportError,
	createTypesenseAdminClient,
	createTypesenseIndexClient,
} from "@acdh-oeaw/typesense-lib";
import { Result } from "better-result";
import * as v from "valibot";

import { metadata } from "../config/metadata.config";
import { type SearchConnectionParams, createClientOptions } from "./client";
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

		const definitionWithMetadata = { ...definition, metadata: collectionMetadata };
		const documents = indexClient.collection(definition, { name });

		return {
			create(): Promise<Result<void, SearchCollectionError>> {
				return Result.tryPromise({
					try() {
						return indexClient.collections.create(definitionWithMetadata, {
							ifNotExists: true,
							name,
						});
					},
					catch(cause) {
						return new SearchCollectionError({ cause });
					},
				});
			},

			reset(): Promise<Result<void, SearchCollectionError>> {
				return Result.tryPromise({
					try() {
						return indexClient.collections.reset(definitionWithMetadata, { name });
					},
					catch(cause) {
						return new SearchCollectionError({ cause });
					},
				});
			},

			/**
			 * Imports all valid documents, and returns an error with those which are not. Also returns an
			 * error without any documents, because callers delete all other documents afterwards.
			 */
			ingest(items: Array<Document>): Promise<Result<void, SearchImportError>> {
				return Result.tryPromise({
					async try() {
						if (items.length === 0) {
							throw new Error("There are no documents to import.");
						}

						const failures: Array<ImportFailure> = [];

						await documents.import(items, {
							action: "upsert",
							/**
							 * In one request, because the client stops after a batch with a document which
							 * typesense rejects.
							 */
							batchSize: items.length,
							onInvalidDocument({ error, id }) {
								failures.push({ id, error: v.summarize(error.issues) });
							},
						});

						if (failures.length > 0) {
							throw new TypesenseImportError(name, failures);
						}
					},
					catch(cause) {
						return new SearchImportError({ cause });
					},
				});
			},

			upsert(document: Document): Promise<Result<void, SearchDocumentUpsertError>> {
				return Result.tryPromise({
					try() {
						return documents.upsert(document);
					},
					catch(cause) {
						return new SearchDocumentUpsertError({ cause });
					},
				});
			},

			/** Also succeeds when the document does not exist. */
			delete(documentId: string): Promise<Result<void, SearchDocumentDeleteError>> {
				return Result.tryPromise({
					async try() {
						await documents.delete(documentId);
					},
					catch(cause) {
						return new SearchDocumentDeleteError({ cause });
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
						return new SearchApiKeyError({ cause });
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
