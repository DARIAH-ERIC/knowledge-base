import { describe, expect, it } from "vitest";

import {
	type TestResponse,
	type TestServer,
	createTestServer,
} from "../test/lib/create-test-server";
import { createResource } from "../test/lib/documents";
import { type SearchServiceConfig, createSearchService } from "./index";

function createService({ node }: TestServer, config?: SearchServiceConfig) {
	return createSearchService({
		apiKey: "key",
		nodes: [node],
		collections: { resources: "test-resources", website: "test-website" },
		config,
	});
}

function createSearchResponse(documents: Array<object>, params?: object): TestResponse {
	return {
		body: {
			facet_counts: [],
			found: documents.length,
			hits: documents.map((document) => {
				return { document, highlight: {}, highlights: [] };
			}),
			out_of: documents.length,
			page: 1,
			request_params: { collection_name: "test-resources", per_page: 20, q: "*" },
			search_time_ms: 1,
			...params,
		},
	};
}

describe("search", () => {
	it("sends the search", async () => {
		await using server = await createTestServer(() => createSearchResponse([]));

		const result = await createService(server).collections.resources.search({
			filterBy: (f) =>
				f.and(f.eq("type", "software"), f.in("working_groups", ["bibliographical-data"])),
			page: 2,
			perPage: 50,
			query: "text",
			queryBy: ["label", "type"],
			sortBy: [{ field: "label", direction: "asc" }],
		});

		expect(result.isOk()).toBe(true);
		expect(server.requests).toHaveLength(1);

		const [{ method, path, searchParams }] = server.requests as [TestServer["requests"][number]];

		expect(method).toBe("GET");
		expect(path).toBe("/collections/test-resources/documents/search");
		expect(searchParams.get("q")).toBe("text");
		expect(searchParams.get("query_by")).toBe("label,type");
		expect(searchParams.get("sort_by")).toBe("label:asc");
		expect(searchParams.get("page")).toBe("2");
		expect(searchParams.get("per_page")).toBe("50");
		expect(searchParams.get("filter_by")).toContain(
			"type:=`software` && working_groups:=[`bibliographical-data`]",
		);
	});

	it("keeps special characters of values together", async () => {
		await using server = await createTestServer(() => createSearchResponse([]));

		await createService(server).collections.resources.search({
			filterBy: (f) => f.in("id", ["hal:a,b", "hal:c] || type:=[service"]),
			query: "*",
		});

		expect(server.requests[0]?.searchParams.get("filter_by")).toBe(
			"id:=[`hal:a,b`, `hal:c] || type:=[service`]",
		);
	});

	it("returns an error for a value which cannot be escaped, without a request", async () => {
		await using server = await createTestServer(() => createSearchResponse([]));

		const result = await createService(server).collections.resources.search({
			filterBy: (f) => f.eq("working_groups", "a`b"),
			query: "*",
		});

		expect(result.isErr() && result.error.cause).toMatchObject({ name: "FilterValueError" });
		expect(server.requests).toHaveLength(0);
	});

	it("searches all text fields by default", async () => {
		await using server = await createTestServer(() => createSearchResponse([]));

		await createService(server).collections.website.search({ query: "text" });

		expect(server.requests[0]?.path).toBe("/collections/test-website/documents/search");
		expect(server.requests[0]?.searchParams.get("per_page")).toBe("20");
		expect(server.requests[0]?.searchParams.get("query_by")?.split(",")).toEqual([
			"source",
			"entity_id",
			"type",
			"label",
			"description",
		]);
	});

	it("returns the documents and the number of pages", async () => {
		const documents = [createResource("a"), createResource("b")];
		await using server = await createTestServer(() =>
			createSearchResponse(documents, {
				found: 5,
				page: 2,
				request_params: { collection_name: "test-resources", per_page: 2, q: "*" },
			}),
		);

		const result = await createService(server).collections.resources.search({
			page: 2,
			perPage: 2,
			query: "*",
		});

		const { items, pagination } = result.unwrap();

		expect(items.map((item) => item.document)).toEqual(documents);
		expect(pagination).toEqual({ page: 2, perPage: 2, total: 5, totalPages: 3 });
	});

	it("repeats a search when the server is not available", async () => {
		await using server = await createTestServer((_request, index) =>
			index === 0
				? { status: 503, body: { message: "Not Ready or Lagging" } }
				: createSearchResponse([createResource("a")]),
		);

		const result = await createService(server).collections.resources.search({ query: "*" });

		expect(result.unwrap().items).toHaveLength(1);
		expect(server.requests).toHaveLength(2);
	});

	it("returns an error for a search which the server rejects", async () => {
		await using server = await createTestServer(() => {
			return { status: 400, body: { message: "Could not parse the filter query." } };
		});

		const result = await createService(server).collections.resources.search({ query: "*" });

		expect(result.isErr() && result.error._tag).toBe("SearchError");
	});

	it("returns null for fields which typesense leaves out", async () => {
		const { authors, upstream_sources, year, ...document } = createResource("a");
		await using server = await createTestServer(() => createSearchResponse([document]));

		const result = await createService(server).collections.resources.search({ query: "*" });

		expect(result.unwrap().items[0]?.document).toEqual({
			...document,
			authors,
			upstream_sources,
			year,
		});
	});

	it("leaves out documents with an unexpected shape", async () => {
		await using server = await createTestServer(() =>
			createSearchResponse([createResource("a"), { ...createResource("b"), type: "dataset" }]),
		);

		const result = await createService(server).collections.resources.search({ query: "*" });

		expect(result.unwrap().items.map((item) => item.document.id)).toEqual(["a"]);
	});

	it("lets the server cache results only when configured", async () => {
		await using server = await createTestServer(() => createSearchResponse([]));

		await createService(server).collections.resources.search({ query: "*" });
		await createService(server, {
			cacheSearchResultsForSeconds: 60,
		}).collections.resources.search({ query: "*" });

		expect(server.requests.map(({ searchParams }) => searchParams.get("use_cache"))).toEqual([
			null,
			"true",
		]);
		expect(server.requests[1]?.searchParams.get("cache_ttl")).toBe("60");
	});
});

describe("getIds", () => {
	it.each(["resources", "website"] as const)(
		"returns the ids of all %s which match, whatever their shape",
		async (collection) => {
			await using server = await createTestServer((_request, index) =>
				index === 0
					? { status: 503, body: { message: "Not Ready or Lagging" } }
					: { body: '{"id":"a"}\n{"id":"b"}' },
			);

			const { resources, website } = createService(server).collections;
			const result =
				collection === "resources"
					? await resources.getIds((f) => f.eq("source", "zenodo"))
					: await website.getIds((f) => f.eq("source", "zenodo"));

			expect(result.unwrap()).toEqual(new Set(["a", "b"]));
			expect(server.requests[1]?.path).toBe(`/collections/test-${collection}/documents/export`);
			expect(server.requests[1]?.searchParams.get("filter_by")).toBe("source:=`zenodo`");
			expect(server.requests[1]?.searchParams.get("include_fields")).toBe("id");
		},
	);

	it("returns an error for a value which cannot be escaped, without a request", async () => {
		await using server = await createTestServer(() => {
			return { body: '{"id":"a"}' };
		});

		const result = await createService(server).collections.website.getIds((f) =>
			f.eq("entity_id", "a`b"),
		);

		expect(result.isErr() && result.error.cause).toMatchObject({ name: "FilterValueError" });
		expect(server.requests).toHaveLength(0);
	});
});
