import type { ResourceDocument, WebsiteEntityDocument } from "../../lib/index";

export function createResource(id: string): ResourceDocument {
	return {
		id,
		source: "ssh-open-marketplace",
		source_id: `source-${id}`,
		source_updated_at: 1_700_000_000_000,
		imported_at: 1_700_000_000_000,
		type: "software",
		label: `Resource ${id}`,
		description: "",
		keywords: [],
		kind: null,
		source_url: null,
		links: [],
		national_consortia: [],
		working_groups: ["bibliographical-data"],
		institutions: [],
		upstream_sources: null,
		authors: null,
		year: null,
		pid: null,
	};
}

export function createWebsiteEntity(id: string): WebsiteEntityDocument {
	return {
		id,
		kind: "entity",
		source: "dariah-knowledge-base",
		source_id: `source-${id}`,
		entity_id: `entity-${id}`,
		source_updated_at: 1_700_000_000_000,
		imported_at: 1_700_000_000_000,
		type: "page",
		label: `Page ${id}`,
		description: "",
		link: `/${id}`,
	};
}
