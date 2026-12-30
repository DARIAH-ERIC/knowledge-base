import type { DariahCampusCurriculum } from "@dariah-eric/client-campus";
import type { ResourceDocument, SearchService, WebsiteDocument } from "@dariah-eric/search";
import type { SearchAdminService } from "@dariah-eric/search/admin";
import { Result } from "better-result";
import { describe, expect, it } from "vitest";

import { type CreateSearchResourcesServiceParams, createSearchResourcesService } from "./service";

function createCurriculum(id: string): DariahCampusCurriculum {
	return {
		id,
		collection: "curriculum",
		version: "1.0.0",
		pid: "",
		title: id,
		summary: { title: id, content: "" },
		license: "",
		locale: "en",
		translations: [],
		"publication-date": "2026-01-01",
		"content-type": "curriculum",
		tags: [],
		editors: [],
		resources: [],
		domain: "",
		"target-group": "",
		"dariah-national-consortia": [],
		"dariah-working-groups": [],
	};
}

/** A search collection in memory, with the ids of its documents. */
function createCollection(initialIds: Array<string>) {
	const ids = new Set(initialIds);

	function getIdsOf(sources: ReadonlyArray<string>) {
		return new Set([...ids].filter((id) => sources.includes(id.split(":")[0]!)));
	}

	const filterBuilder = {
		eq: (_field: string, source: string) => getIdsOf([source]),
		in: (_field: string, sources: ReadonlyArray<string>) => getIdsOf(sources),
	};

	return {
		ids,
		admin: {
			ingest(documents: Array<ResourceDocument | WebsiteDocument>) {
				for (const document of documents) {
					ids.add(document.id);
				}
				return Promise.resolve(Result.ok());
			},
			delete(id: string) {
				ids.delete(id);
				return Promise.resolve(Result.ok());
			},
		},
		search: {
			getIds(filterBy: (f: typeof filterBuilder) => Set<string>) {
				return Promise.resolve(Result.ok(filterBy(filterBuilder)));
			},
		},
	};
}

/** DARIAH-Campus has the curricula, and the other sources respond without any documents. */
function setup(params: { curricula: Array<string>; indexed: Array<string> }) {
	const resources = createCollection(params.indexed);
	const website = createCollection([...params.indexed, "news:1"]);

	function listNone() {
		return Promise.resolve(Result.ok([]));
	}

	const service = createSearchResourcesService({
		campus: {
			curricula: {
				listAll: () => Promise.resolve(Result.ok(params.curricula.map(createCurriculum))),
			},
			resources: { listAll: listNone },
		},
		episciences: { search: { listAll: listNone } },
		sshoc: { items: { searchAll: listNone } },
		zenodo: { records: { listAll: listNone } },
		search: {
			collections: { resources: resources.admin, website: website.admin },
		} as unknown as SearchAdminService,
		searchService: {
			collections: { resources: resources.search, website: website.search },
		} as unknown as SearchService,
		sshocMarketplaceBaseUrl: "https://marketplace.example.org",
		orgUnits: {},
	} as unknown as CreateSearchResourcesServiceParams);

	return { resources, service, website };
}

const campusIds = ["dariah-campus:1", "dariah-campus:2", "dariah-campus:3", "dariah-campus:4"];

describe("syncSearchResources", () => {
	it("adds new documents and deletes those which no longer exist", async () => {
		const { resources, service, website } = setup({
			curricula: ["3", "4", "5"],
			indexed: campusIds,
		});

		const result = await service.syncSearchResources();

		const expected = ["dariah-campus:3", "dariah-campus:4", "dariah-campus:5"];
		expect([...resources.ids]).toEqual(expected);
		expect([...website.ids].toSorted()).toEqual([...expected, "news:1"]);
		expect(result).toMatchObject({ count: 3, failedCount: 0 });
	});

	it("allows a source to shrink to half its documents", async () => {
		const { resources, service } = setup({ curricula: ["1", "2"], indexed: campusIds });

		await service.syncSearchResources();

		expect([...resources.ids]).toEqual(["dariah-campus:1", "dariah-campus:2"]);
	});

	/** More likely, the source has only returned a part of its documents. */
	it("changes nothing when a source has less than half its documents", async () => {
		const { resources, service, website } = setup({ curricula: ["5"], indexed: campusIds });

		await expect(service.syncSearchResources()).rejects.toThrow("dariah-campus (1 instead of 4)");

		expect([...resources.ids]).toEqual(campusIds);
		expect([...website.ids]).toEqual([...campusIds, "news:1"]);
	});

	it("changes nothing when all documents of one source are missing", async () => {
		const indexed = [...campusIds, "zenodo:1", "zenodo:2"];
		const { resources, service } = setup({ curricula: ["1", "2", "3", "4"], indexed });

		await expect(service.syncSearchResources()).rejects.toThrow("zenodo (0 instead of 2)");

		expect([...resources.ids]).toEqual(indexed);
	});

	it("deletes the missing documents when forced to", async () => {
		const { resources, service } = setup({
			curricula: ["5"],
			indexed: [...campusIds, "zenodo:1"],
		});

		await service.syncSearchResources({ force: true });

		expect([...resources.ids]).toEqual(["dariah-campus:5"]);
	});
});
