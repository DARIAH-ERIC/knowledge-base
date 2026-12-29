import { describe, expect, it } from "vitest";

import {
	type TestRequest,
	type TestResponse,
	type TestServer,
	createTestServer,
} from "../test/lib/create-test-server";
import { createResource, createWebsiteEntity } from "../test/lib/documents";
import { createSearchAdminService } from "./admin";

const notFound: TestResponse = { status: 404, body: { message: "Not Found" } };
const unavailable: TestResponse = { status: 503, body: { message: "Not Ready or Lagging" } };

const collectionInfo = {
	name: "test-website",
	num_documents: 1,
	created_at: 1_700_000_000,
	fields: [],
};

function createService({ node }: TestServer) {
	return createSearchAdminService({
		apiKey: "key",
		nodes: [node],
		collections: { resources: "test-resources", website: "test-website" },
		serviceId: 1,
	});
}

function getSteps({ requests }: TestServer): Array<string> {
	return requests.map(({ method, path }) => `${method} ${path}`);
}

function parseLines(body: string): Array<{ id: string }> {
	return body
		.split("\n")
		.filter((line) => line !== "")
		.map((line) => JSON.parse(line) as { id: string });
}

/** Responds like typesense, which imports the other documents when some are rejected. */
function importDocuments(
	request: TestRequest,
	imported: Set<string>,
	rejected: string,
): TestResponse {
	const lines = parseLines(request.body).map(({ id }) => {
		if (id === rejected) {
			return {
				success: false,
				id,
				error: "Field `label` must be a string.",
				code: 400,
				document: "",
			};
		}
		imported.add(id);
		return { success: true, id };
	});

	return { body: lines.map((line) => JSON.stringify(line)).join("\n") };
}

describe("collections", () => {
	it.each([
		{
			collection: "resources" as const,
			fields: [
				{ name: "source", type: "string", facet: true },
				{ name: "source_updated_at", type: "int64", optional: true },
				{ name: "national_consortia", type: "string[]", facet: true, optional: true },
				{ name: "working_groups", type: "string[]", facet: true, optional: true },
				{ name: "institutions", type: "string[]", facet: true, optional: true },
				{ name: "upstream_sources", type: "string[]", facet: true, optional: true },
				{ name: "type", type: "string", facet: true },
				{ name: "label", type: "string", sort: true },
				{ name: "description", type: "string" },
				{ name: "keywords", type: "string[]", facet: true },
				{ name: "year", type: "int32", facet: true, optional: true },
			],
		},
		{
			collection: "website" as const,
			fields: [
				{ name: "source", type: "string", facet: true },
				{ name: "entity_id", type: "string", optional: true },
				{ name: "source_updated_at", type: "int64", optional: true },
				{ name: "type", type: "string", facet: true },
				{ name: "label", type: "string", sort: true },
				{ name: "description", type: "string" },
			],
		},
	])("creates the $collection collection", async ({ collection, fields }) => {
		await using server = await createTestServer(({ method }) =>
			method === "GET" ? notFound : { status: 201, body: collectionInfo },
		);

		const result = await createService(server).collections[collection].create();

		expect(result.isOk()).toBe(true);
		expect(getSteps(server)).toEqual([`GET /collections/test-${collection}`, "POST /collections"]);

		const schema = JSON.parse(server.requests[1]!.body) as {
			name: string;
			metadata: Record<string, unknown>;
			fields: Array<{ name: string; type: string; index?: boolean; sort?: boolean }>;
		};

		expect(schema.name).toBe(`test-${collection}`);
		expect(schema.metadata).toMatchObject({ service_ids: [1] });
		/** Typesense also stores fields which are not indexed, whether they are declared or not. */
		expect(
			schema.fields
				.filter((field) => field.index !== false)
				/** Numbers are sortable by default. */
				.map(({ index: _index, sort, ...field }) =>
					sort === true && field.type === "string" ? { ...field, sort } : field,
				),
		).toEqual(fields);
	});

	it("keeps a collection which exists", async () => {
		await using server = await createTestServer(() => {
			return { body: collectionInfo };
		});

		const result = await createService(server).collections.website.create();

		expect(result.isOk()).toBe(true);
		expect(getSteps(server)).toEqual(["GET /collections/test-website"]);
	});

	it("replaces a collection which exists when resetting it", async () => {
		await using server = await createTestServer(() => {
			return { body: collectionInfo };
		});

		const result = await createService(server).collections.website.reset();

		expect(result.isOk()).toBe(true);
		expect(getSteps(server)).toEqual([
			"GET /collections/test-website",
			"DELETE /collections/test-website",
			"POST /collections",
		]);
	});
});

describe("documents", () => {
	it("replaces documents with the same id", async () => {
		const imported = new Set<string>();
		await using server = await createTestServer((request) =>
			importDocuments(request, imported, ""),
		);

		const result = await createService(server).collections.resources.ingest([
			createResource("a"),
			createResource("b"),
		]);

		expect(result.isOk()).toBe(true);
		expect(server.requests[0]?.path).toBe("/collections/test-resources/documents/import");
		expect(server.requests[0]?.searchParams.get("action")).toBe("upsert");
		expect(parseLines(server.requests[0]!.body)[0]).toEqual(createResource("a"));
		expect([...imported]).toEqual(["a", "b"]);
	});

	it("imports the other documents when the server rejects one", async () => {
		const documents = Array.from({ length: 2500 }, (_, index) =>
			createWebsiteEntity(String(index)),
		);
		const imported = new Set<string>();
		await using server = await createTestServer((request) =>
			importDocuments(request, imported, "5"),
		);

		const result = await createService(server).collections.website.ingest(documents);

		expect(result.isErr() && result.error._tag).toBe("SearchImportError");
		expect(imported.size).toBe(2499);
	});

	it("imports the other documents when one does not have the expected shape", async () => {
		const documents = Array.from({ length: 2500 }, (_, index) =>
			createWebsiteEntity(String(index)),
		);
		documents[5] = { ...documents[5]!, label: undefined as unknown as string };
		const imported = new Set<string>();
		await using server = await createTestServer((request) =>
			importDocuments(request, imported, ""),
		);

		const result = await createService(server).collections.website.ingest(documents);

		expect(result.isErr() && String(result.error.cause)).toContain("1 documents failed to import");
		expect(result.isErr() && String(result.error.cause)).toContain("label");
		expect(imported.size).toBe(2499);
		expect(imported.has("5")).toBe(false);
	});

	it("returns an error when there are no documents to import", async () => {
		await using server = await createTestServer(() => {
			return { body: "" };
		});

		const result = await createService(server).collections.website.ingest([]);

		expect(result.isErr() && result.error._tag).toBe("SearchImportError");
	});

	it("repeats an import when the server is not available", async () => {
		const imported = new Set<string>();
		await using server = await createTestServer((request, index) =>
			index === 0 ? unavailable : importDocuments(request, imported, ""),
		);

		const result = await createService(server).collections.resources.ingest([createResource("a")]);

		expect(result.isOk()).toBe(true);
		expect(imported.size).toBe(1);
	});

	it("repeats an upsert when the server is not available", async () => {
		await using server = await createTestServer((_request, index) =>
			index === 0 ? unavailable : { status: 201, body: createWebsiteEntity("a") },
		);

		const result = await createService(server).collections.website.upsert(createWebsiteEntity("a"));

		expect(result.isOk()).toBe(true);
		expect(getSteps(server)).toEqual([
			"POST /collections/test-website/documents",
			"POST /collections/test-website/documents",
		]);
		expect(server.requests[1]?.searchParams.get("action")).toBe("upsert");
		expect(JSON.parse(server.requests[1]!.body)).toEqual(createWebsiteEntity("a"));
	});

	it("deletes a document", async () => {
		await using server = await createTestServer(() => {
			return { body: createWebsiteEntity("a:b") };
		});

		const result = await createService(server).collections.website.delete("a:b");

		expect(result.isOk()).toBe(true);
		expect(getSteps(server)).toEqual(["DELETE /collections/test-website/documents/a%3Ab"]);
	});

	it("succeeds when a document to delete does not exist", async () => {
		await using server = await createTestServer(() => {
			return { status: 404, body: { message: "Could not find a document with id: a" } };
		});

		const result = await createService(server).collections.website.delete("a");

		expect(result.isOk()).toBe(true);
	});

	it("returns an error when the collection of a document to delete does not exist", async () => {
		await using server = await createTestServer(() => {
			return { status: 404, body: { message: "Collection not found" } };
		});

		const result = await createService(server).collections.website.delete("a");

		expect(result.isErr() && result.error._tag).toBe("SearchDocumentDeleteError");
	});

	it("returns an error when a document cannot be deleted", async () => {
		await using server = await createTestServer(() => {
			return { status: 401, body: { message: "Forbidden" } };
		});

		const result = await createService(server).collections.website.delete("a");

		expect(result.isErr() && result.error._tag).toBe("SearchDocumentDeleteError");
		expect(result.isErr() && String(result.error.cause)).toContain("Forbidden");
	});
});

describe("api keys", () => {
	it("creates a key which can only read both collections", async () => {
		await using server = await createTestServer(() => {
			return { status: 201, body: { id: 1, value: "secret" } };
		});

		const result = await createService(server).apiKeys.create();

		expect(result.unwrap()).toBe("secret");
		expect(JSON.parse(server.requests[0]!.body)).toMatchObject({
			actions: ["documents:export", "documents:get", "documents:search"],
			collections: ["test-resources", "test-website"],
		});
	});
});
