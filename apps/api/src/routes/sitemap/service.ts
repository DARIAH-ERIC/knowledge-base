/* eslint-disable @typescript-eslint/explicit-module-boundary-types */

import * as schema from "@dariah-eric/database/schema";

import { getEntityRefsByDocumentId } from "@/lib/relations";
import { getWebsiteHref } from "@/lib/website-routes";
import type { Database, Transaction } from "@/middlewares/db";
import { hardcodedWorkingGroupsGovernanceBody } from "@/routes/governance-bodies/hardcoded-working-groups";
import type { SitemapEntityType } from "@/routes/sitemap/schemas";
import { and, eq, inArray, isNotNull } from "@/services/db/sql";

/**
 * Sitemap types that live in their own subtype table and are found generically via the entity type,
 * i.e. everything except the organisational-unit subtypes (whose subtype only exists on the version
 * row, and which need their own published-and-has-a-page filters).
 */
const documentEntityTypes = [
	"documents_policies",
	"events",
	"funding_calls",
	"impact_case_studies",
	"news",
	"opportunities",
	"pages",
	"persons",
	"projects",
	"spotlight_articles",
] as const satisfies ReadonlyArray<SitemapEntityType>;

function isDocumentEntityType(type: string): type is (typeof documentEntityTypes)[number] {
	return (documentEntityTypes as ReadonlyArray<string>).includes(type);
}

/**
 * Types whose url lists all their documents rather than showing one: every document and policy is
 * surfaced on `/about/documents`. Such a url has no title of its own, even with only one document.
 */
const listingEntityTypes = new Set<SitemapEntityType>(["documents_policies"]);

interface SitemapSource {
	/** `entities.id`. `null` for an entity the api synthesises, which carries its `title` instead. */
	documentId: string | null;
	type: SitemapEntityType;
	slug: string;
	lastModified: Date;
	title?: string;
}

/**
 * Every website url that can be derived from published content, one entry per url.
 *
 * Deliberately unpaginated: the payload is one href, title and timestamp per public document (a few
 * thousand today, far below the 50.000-url sitemap limit), and a sitemap that arrives in pages is a
 * sitemap the consumer can assemble incorrectly.
 */
export async function getSitemap(db: Database | Transaction) {
	const [documents, workingGroups, countries, governanceBodies] = await Promise.all([
		getPublishedDocuments(db),
		getPublishedWorkingGroups(db),
		getPublishedCountries(db),
		getPublishedGovernanceBodies(db),
	]);

	/**
	 * Keyed by href, not by document: several documents can share a url — every document and policy
	 * is surfaced on `/about/documents` — and such a url is only as old as its newest document.
	 */
	const entries = new Map<string, SitemapSource & { href: string; isShared: boolean }>();
	let unresolved = 0;

	const sources = [
		...documents,
		...workingGroups,
		...countries,
		...governanceBodies,
		getWorkingGroupsGovernanceBody(workingGroups),
	];

	for (const source of sources) {
		const href = getWebsiteHref(source.type, { slug: source.slug });

		if (href == null) {
			unresolved += 1;
			continue;
		}

		const entry = entries.get(href);

		if (entry == null) {
			entries.set(href, { ...source, href, isShared: false });
		} else {
			entry.isShared = true;

			if (source.lastModified > entry.lastModified) {
				entry.lastModified = source.lastModified;
			}
		}
	}

	/** Only for urls which show a single document: one query for all of them. */
	const titledEntries = Array.from(entries.values()).filter(
		(entry) => !entry.isShared && !listingEntityTypes.has(entry.type),
	);
	const refs = await getEntityRefsByDocumentId(
		db,
		titledEntries.flatMap((entry) => (entry.documentId != null ? [entry.documentId] : [])),
	);
	const titles = new Map(
		titledEntries.map((entry) => [
			entry.href,
			entry.title ?? (entry.documentId != null ? refs.get(entry.documentId)?.label : undefined),
		]),
	);

	const data = Array.from(entries.values())
		.toSorted((a, z) => (a.href < z.href ? -1 : a.href > z.href ? 1 : 0))
		.map((entry) => {
			return {
				href: entry.href,
				type: entry.type,
				title: titles.get(entry.href) ?? null,
				lastModified: entry.lastModified.toISOString(),
			};
		});

	return { data, total: data.length, unresolved };
}

/**
 * Read across all entity types at once, rather than per type: the lifecycle view already knows
 * which documents have a published version and when it was published, and the sitemap needs nothing
 * from the subtype tables.
 */
async function getPublishedDocuments(db: Database | Transaction): Promise<Array<SitemapSource>> {
	const rows = await db
		.select({
			documentId: schema.entities.id,
			type: schema.entityTypes.type,
			slug: schema.entities.slug,
			lastModified: schema.documentLifecycle.publishedUpdatedAt,
		})
		.from(schema.entities)
		.innerJoin(schema.entityTypes, eq(schema.entityTypes.id, schema.entities.typeId))
		.innerJoin(
			schema.documentLifecycle,
			eq(schema.documentLifecycle.documentId, schema.entities.id),
		)
		.where(
			and(
				inArray(schema.entityTypes.type, documentEntityTypes),
				// `published_updated_at` is set exactly when a published version exists.
				isNotNull(schema.documentLifecycle.publishedId),
			),
		);

	return rows.flatMap((row) => {
		if (row.lastModified == null || !isDocumentEntityType(row.type)) {
			return [];
		}

		return [
			{
				documentId: row.documentId,
				type: row.type,
				slug: row.slug,
				lastModified: row.lastModified,
			},
		];
	});
}

async function getPublishedWorkingGroups(
	db: Database | Transaction,
): Promise<Array<SitemapSource>> {
	const items = await db.query.workingGroups.findMany({
		where: {
			entityVersion: {
				status: {
					type: "published",
				},
			},
		},
		columns: {
			id: true,
		},
		with: {
			entityVersion: {
				columns: { updatedAt: true },
				with: {
					entity: {
						columns: { id: true, slug: true },
					},
				},
			},
		},
	});

	return items.map((item) => {
		return {
			documentId: item.entityVersion.entity.id,
			type: "working_group",
			slug: item.entityVersion.entity.slug,
			lastModified: item.entityVersion.updatedAt,
		};
	});
}

async function getPublishedGovernanceBodies(
	db: Database | Transaction,
): Promise<Array<SitemapSource>> {
	const items = await db.query.organisationalUnits.findMany({
		where: {
			entityVersion: {
				status: {
					type: "published",
				},
			},
			type: {
				type: "governance_body",
			},
		},
		columns: {
			id: true,
		},
		with: {
			entityVersion: {
				columns: { updatedAt: true },
				with: {
					entity: {
						columns: { id: true, slug: true },
					},
				},
			},
		},
	});

	return items.map((item) => {
		return {
			documentId: item.entityVersion.entity.id,
			type: "governance_body",
			slug: item.entityVersion.entity.slug,
			lastModified: item.entityVersion.updatedAt,
		};
	});
}

/**
 * The working groups governance body has no entity in the database (the api synthesises it), but it
 * has a page of its own. It lists the working group chairs, so it is as old as its newest working
 * group.
 */
function getWorkingGroupsGovernanceBody(workingGroups: Array<SitemapSource>): SitemapSource {
	let lastModified = new Date(hardcodedWorkingGroupsGovernanceBody.publishedAt);

	for (const workingGroup of workingGroups) {
		if (workingGroup.lastModified > lastModified) {
			lastModified = workingGroup.lastModified;
		}
	}

	return {
		documentId: null,
		type: "governance_body",
		slug: hardcodedWorkingGroupsGovernanceBody.entity.slug,
		lastModified,
		title: hardcodedWorkingGroupsGovernanceBody.name,
	};
}

/**
 * Countries come from the members-and-partners view rather than from all published countries: a
 * country page exists only for members, observers and cooperating partners — exactly what the view
 * holds, and exactly what `/api/v1/members-partners` serves.
 */
async function getPublishedCountries(db: Database | Transaction): Promise<Array<SitemapSource>> {
	const items = await db.query.membersAndPartners.findMany({
		where: {
			entityVersion: {
				status: {
					type: "published",
				},
			},
		},
		columns: {
			id: true,
		},
		with: {
			entityVersion: {
				columns: { updatedAt: true },
				with: {
					entity: {
						columns: { id: true, slug: true },
					},
				},
			},
		},
	});

	return items.map((item) => {
		return {
			documentId: item.entityVersion.entity.id,
			type: "country",
			slug: item.entityVersion.entity.slug,
			lastModified: item.entityVersion.updatedAt,
		};
	});
}
