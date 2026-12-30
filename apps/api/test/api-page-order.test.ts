import { testClient } from "hono/testing";
import type { OpenAPIV3_1 } from "openapi-types";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { app, openapi } from "@/app";
import { createApp } from "@/lib/factory";
import { db } from "@/services/db";

/**
 * Postgres may return rows which are equal in every sorted column in a different order for each
 * query, so that an entry is on two pages of a list, or on none. Whether it does cannot be tested
 * reliably, so this looks at the queries: the last column a page is sorted by must be unique.
 */
const page = / limit \$\d+ offset \$\d+/g;
const pageInTotalOrder = /\b"?id"?(?: asc| desc)? limit \$\d+ offset \$\d+/g;

/** Every list which can be read in pages, except for the newsletters, which are not in our database. */
async function getPagedPaths(): Promise<Array<string>> {
	const client = testClient(createApp().route("/docs", openapi));
	const response = await client.docs["openapi.json"].$get();
	const document = (await response.json()) as OpenAPIV3_1.Document;

	return Object.entries(document.paths ?? {}).flatMap(([path, item]) => {
		const isPaged = item?.get?.parameters?.some(
			(parameter) => "name" in parameter && parameter.name === "offset",
		);
		return isPaged === true && !path.endsWith("/newsletters") ? [path] : [];
	});
}

/** The queries run for `path` which read a single page. */
async function getPageQueries(path: string): Promise<Array<string>> {
	const query = vi.spyOn(db.$client, "query");

	try {
		const response = await app.request(`${path}?limit=2&offset=1`);
		expect(response.status, path).toBe(200);

		return query.mock.calls
			.map(([config]) => (config as unknown as { text: string }).text)
			.map((text) => text.trim().replaceAll(/\s+/g, " ").toLowerCase())
			.filter((text) => text.search(page) !== -1);
	} finally {
		query.mockRestore();
	}
}

describe("lists which are read in pages", () => {
	let paths: Array<string> = [];

	beforeAll(async () => {
		paths = await getPagedPaths();
	});

	it("have a total order", async () => {
		expect(paths.length).toBeGreaterThan(0);

		const unordered: Array<string> = [];
		for (const path of paths) {
			const queries = await getPageQueries(path);
			expect(queries.length, `queries for ${path}`).toBeGreaterThan(0);

			if (
				!queries.every(
					(query) => query.match(page)?.length === query.match(pageInTotalOrder)?.length,
				)
			) {
				unordered.push(path);
			}
		}

		expect(unordered).toEqual([]);
	});
});
