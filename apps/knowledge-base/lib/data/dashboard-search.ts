import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";

import { getUserAllCountryReports, getUserAllWorkingGroupReports } from "@/lib/data/reporting";
import { db } from "@/lib/db";
import { matchesAllTerms } from "@/lib/db/search";
import { alias, and, desc, eq, inArray, sql } from "@/lib/db/sql";

export interface DashboardSearchResult {
	id: string;
	type: "person" | "project" | "organisational-unit" | "website-content" | "report";
	label: string;
	description: string;
	href: string;
}

const organisationalUnitTypeHrefs: Record<string, string> = {
	country: "/dashboard/administrator/countries",
	governance_body: "/dashboard/administrator/governance-bodies",
	institution: "/dashboard/administrator/institutions",
	national_consortium: "/dashboard/administrator/national-consortia",
	working_group: "/dashboard/administrator/working-groups",
};

function formatOrganisationalUnitType(type: string): string {
	return type.replaceAll("_", " ");
}

/** Admins search everything; other users only find their own reports. */
export async function searchDashboard(
	user: User,
	params: { limit: number; query: string },
): Promise<Array<DashboardSearchResult>> {
	const { limit, query } = params;

	const [
		persons,
		projects,
		organisationalUnits,
		pages,
		spotlightArticles,
		impactCaseStudies,
		news,
		events,
		opportunities,
		fundingCalls,
		documentsPolicies,
		reports,
	] = await Promise.all([
		user.role === "admin" ? searchPersons(query, limit) : [],
		user.role === "admin" ? searchProjects(query, limit) : [],
		user.role === "admin" ? searchOrganisationalUnits(query, limit) : [],
		user.role === "admin" ? searchPages(query, limit) : [],
		user.role === "admin" ? searchSpotlightArticles(query, limit) : [],
		user.role === "admin" ? searchImpactCaseStudies(query, limit) : [],
		user.role === "admin" ? searchNews(query, limit) : [],
		user.role === "admin" ? searchEvents(query, limit) : [],
		user.role === "admin" ? searchOpportunities(query, limit) : [],
		user.role === "admin" ? searchFundingCalls(query, limit) : [],
		user.role === "admin" ? searchDocumentsPolicies(query, limit) : [],
		searchReports(user, query, limit),
	]);

	return [
		...reports,
		...persons,
		...projects,
		...organisationalUnits,
		...pages,
		...spotlightArticles,
		...impactCaseStudies,
		...news,
		...events,
		...opportunities,
		...fundingCalls,
		...documentsPolicies,
	].slice(0, limit);
}

async function searchReports(
	user: User,
	query: string,
	limit: number,
): Promise<Array<DashboardSearchResult>> {
	if (user.role === "admin") {
		const [countryReports, workingGroupReports] = await Promise.all([
			searchCountryReports(query, limit),
			searchWorkingGroupReports(query, limit),
		]);

		return [...countryReports, ...workingGroupReports].slice(0, limit);
	}

	const [ownCountryReports, ownWorkingGroupReports] = await Promise.all([
		getUserAllCountryReports(user),
		getUserAllWorkingGroupReports(user),
	]);
	const [countryReports, workingGroupReports] = await Promise.all([
		searchCountryReports(query, limit, getHrefsByReportId(ownCountryReports)),
		searchWorkingGroupReports(query, limit, getHrefsByReportId(ownWorkingGroupReports)),
	]);

	return [...countryReports, ...workingGroupReports].slice(0, limit);
}

function getHrefsByReportId(
	reports: Array<{ reportHref: string; reportId: string }>,
): Map<string, string> {
	return new Map(reports.map((report) => [report.reportId, report.reportHref]));
}

/**
 * Admins search all reports, listed with the latest name of their country. For others, pass the
 * reports they may read as `hrefsByReportId`: only those are searched, by the published name.
 */
async function searchCountryReports(
	query: string,
	limit: number,
	hrefsByReportId?: Map<string, string>,
): Promise<Array<DashboardSearchResult>> {
	if (hrefsByReportId?.size === 0) {
		return [];
	}

	const countryReportLifecycle = alias(
		schema.documentLifecycle,
		"dashboard_search_country_report_lifecycle",
	);
	const pickedVersion =
		hrefsByReportId == null
			? sql`COALESCE(${countryReportLifecycle.draftId}, ${countryReportLifecycle.publishedId})`
			: sql`COALESCE(${countryReportLifecycle.publishedId}, ${countryReportLifecycle.draftId})`;

	const rows = await db
		.select({
			id: schema.countryReports.id,
			year: schema.reportingCampaigns.year,
			countryName: schema.organisationalUnits.name,
		})
		.from(schema.countryReports)
		.innerJoin(
			schema.reportingCampaigns,
			eq(schema.reportingCampaigns.id, schema.countryReports.campaignId),
		)
		.innerJoin(
			countryReportLifecycle,
			eq(countryReportLifecycle.documentId, schema.countryReports.countryDocumentId),
		)
		.innerJoin(schema.organisationalUnits, sql`${schema.organisationalUnits.id} = ${pickedVersion}`)
		.where(
			and(
				hrefsByReportId != null
					? inArray(schema.countryReports.id, [...hrefsByReportId.keys()])
					: undefined,
				matchesAllTerms(
					query,
					schema.organisationalUnits.name,
					schema.organisationalUnits.acronym,
					sql`${schema.reportingCampaigns.year}::text`,
				),
			),
		)
		.orderBy(desc(schema.reportingCampaigns.year), schema.organisationalUnits.name)
		.limit(limit);

	return rows.map((report) => {
		return {
			id: report.id,
			type: "report",
			label: `${report.countryName} ${report.year}`,
			description: "Country report",
			href:
				hrefsByReportId?.get(report.id) ?? `/dashboard/administrator/country-reports/${report.id}`,
		};
	});
}

/** See {@link searchCountryReports}. */
async function searchWorkingGroupReports(
	query: string,
	limit: number,
	hrefsByReportId?: Map<string, string>,
): Promise<Array<DashboardSearchResult>> {
	if (hrefsByReportId?.size === 0) {
		return [];
	}

	const workingGroupReportLifecycle = alias(
		schema.documentLifecycle,
		"dashboard_search_working_group_report_lifecycle",
	);
	const pickedVersion =
		hrefsByReportId == null
			? sql`COALESCE(${workingGroupReportLifecycle.draftId}, ${workingGroupReportLifecycle.publishedId})`
			: sql`COALESCE(${workingGroupReportLifecycle.publishedId}, ${workingGroupReportLifecycle.draftId})`;

	const rows = await db
		.select({
			id: schema.workingGroupReports.id,
			year: schema.reportingCampaigns.year,
			workingGroupName: schema.organisationalUnits.name,
		})
		.from(schema.workingGroupReports)
		.innerJoin(
			schema.reportingCampaigns,
			eq(schema.reportingCampaigns.id, schema.workingGroupReports.campaignId),
		)
		.innerJoin(
			workingGroupReportLifecycle,
			eq(workingGroupReportLifecycle.documentId, schema.workingGroupReports.workingGroupDocumentId),
		)
		.innerJoin(schema.organisationalUnits, sql`${schema.organisationalUnits.id} = ${pickedVersion}`)
		.where(
			and(
				hrefsByReportId != null
					? inArray(schema.workingGroupReports.id, [...hrefsByReportId.keys()])
					: undefined,
				matchesAllTerms(
					query,
					schema.organisationalUnits.name,
					schema.organisationalUnits.acronym,
					sql`${schema.reportingCampaigns.year}::text`,
				),
			),
		)
		.orderBy(desc(schema.reportingCampaigns.year), schema.organisationalUnits.name)
		.limit(limit);

	return rows.map((report) => {
		return {
			id: report.id,
			type: "report",
			label: `${report.workingGroupName} ${report.year}`,
			description: "Working group report",
			href:
				hrefsByReportId?.get(report.id) ??
				`/dashboard/administrator/working-group-reports/${report.id}`,
		};
	});
}

async function searchPersons(query: string, limit: number): Promise<Array<DashboardSearchResult>> {
	const personEntities = alias(schema.entities, "dashboard_search_person_entities");
	const personLifecycle = alias(schema.documentLifecycle, "dashboard_search_person_lifecycle");
	const pickedVersion = sql`COALESCE(${personLifecycle.draftId}, ${personLifecycle.publishedId})`;

	const rows = await db
		.select({
			documentId: personEntities.id,
			slug: personEntities.slug,
			name: schema.persons.name,
			sortName: schema.persons.sortName,
		})
		.from(personEntities)
		.innerJoin(personLifecycle, eq(personLifecycle.documentId, personEntities.id))
		.innerJoin(schema.persons, sql`${schema.persons.id} = ${pickedVersion}`)
		.where(matchesAllTerms(query, schema.persons.name))
		.orderBy(schema.persons.sortName)
		.limit(limit);

	return rows.map((item) => {
		return {
			id: item.documentId,
			type: "person",
			label: item.name,
			description: "Person",
			href: `/dashboard/administrator/persons/${item.slug}/edit`,
		};
	});
}

async function searchPages(query: string, limit: number): Promise<Array<DashboardSearchResult>> {
	const pageEntities = alias(schema.entities, "dashboard_search_page_entities");
	const pageLifecycle = alias(schema.documentLifecycle, "dashboard_search_page_lifecycle");
	const pickedVersion = sql`COALESCE(${pageLifecycle.draftId}, ${pageLifecycle.publishedId})`;

	const rows = await db
		.select({
			documentId: pageEntities.id,
			slug: pageEntities.slug,
			title: schema.pages.title,
		})
		.from(pageEntities)
		.innerJoin(pageLifecycle, eq(pageLifecycle.documentId, pageEntities.id))
		.innerJoin(schema.pages, sql`${schema.pages.id} = ${pickedVersion}`)
		.where(matchesAllTerms(query, schema.pages.title))
		.orderBy(schema.pages.title)
		.limit(limit);

	return rows.map((item) => {
		return {
			id: item.documentId,
			type: "website-content",
			label: item.title,
			description: "Page",
			href: `/dashboard/website/pages/${item.slug}/edit`,
		};
	});
}

async function searchSpotlightArticles(
	query: string,
	limit: number,
): Promise<Array<DashboardSearchResult>> {
	const spotlightEntities = alias(schema.entities, "dashboard_search_spotlight_entities");
	const spotlightLifecycle = alias(
		schema.documentLifecycle,
		"dashboard_search_spotlight_lifecycle",
	);
	const pickedVersion = sql`COALESCE(${spotlightLifecycle.draftId}, ${spotlightLifecycle.publishedId})`;

	const rows = await db
		.select({
			documentId: spotlightEntities.id,
			slug: spotlightEntities.slug,
			title: schema.spotlightArticles.title,
		})
		.from(spotlightEntities)
		.innerJoin(spotlightLifecycle, eq(spotlightLifecycle.documentId, spotlightEntities.id))
		.innerJoin(schema.spotlightArticles, sql`${schema.spotlightArticles.id} = ${pickedVersion}`)
		.where(matchesAllTerms(query, schema.spotlightArticles.title))
		.orderBy(schema.spotlightArticles.title)
		.limit(limit);

	return rows.map((item) => {
		return {
			id: item.documentId,
			type: "website-content",
			label: item.title,
			description: "Spotlight article",
			href: `/dashboard/website/spotlight-articles/${item.slug}/edit`,
		};
	});
}

async function searchImpactCaseStudies(
	query: string,
	limit: number,
): Promise<Array<DashboardSearchResult>> {
	const impactEntities = alias(schema.entities, "dashboard_search_impact_entities");
	const impactLifecycle = alias(schema.documentLifecycle, "dashboard_search_impact_lifecycle");
	const pickedVersion = sql`COALESCE(${impactLifecycle.draftId}, ${impactLifecycle.publishedId})`;

	const rows = await db
		.select({
			documentId: impactEntities.id,
			slug: impactEntities.slug,
			title: schema.impactCaseStudies.title,
		})
		.from(impactEntities)
		.innerJoin(impactLifecycle, eq(impactLifecycle.documentId, impactEntities.id))
		.innerJoin(schema.impactCaseStudies, sql`${schema.impactCaseStudies.id} = ${pickedVersion}`)
		.where(matchesAllTerms(query, schema.impactCaseStudies.title))
		.orderBy(schema.impactCaseStudies.title)
		.limit(limit);

	return rows.map((item) => {
		return {
			id: item.documentId,
			type: "website-content",
			label: item.title,
			description: "Impact case study",
			href: `/dashboard/website/impact-case-studies/${item.slug}/edit`,
		};
	});
}

async function searchNews(query: string, limit: number): Promise<Array<DashboardSearchResult>> {
	const newsEntities = alias(schema.entities, "dashboard_search_news_entities");
	const newsLifecycle = alias(schema.documentLifecycle, "dashboard_search_news_lifecycle");
	const pickedVersion = sql`COALESCE(${newsLifecycle.draftId}, ${newsLifecycle.publishedId})`;

	const rows = await db
		.select({
			documentId: newsEntities.id,
			slug: newsEntities.slug,
			title: schema.news.title,
		})
		.from(newsEntities)
		.innerJoin(newsLifecycle, eq(newsLifecycle.documentId, newsEntities.id))
		.innerJoin(schema.news, sql`${schema.news.id} = ${pickedVersion}`)
		.where(matchesAllTerms(query, schema.news.title))
		.orderBy(schema.news.title)
		.limit(limit);

	return rows.map((item) => {
		return {
			id: item.documentId,
			type: "website-content",
			label: item.title,
			description: "News",
			href: `/dashboard/website/news/${item.slug}/edit`,
		};
	});
}

async function searchEvents(query: string, limit: number): Promise<Array<DashboardSearchResult>> {
	const eventEntities = alias(schema.entities, "dashboard_search_event_entities");
	const eventLifecycle = alias(schema.documentLifecycle, "dashboard_search_event_lifecycle");
	const pickedVersion = sql`COALESCE(${eventLifecycle.draftId}, ${eventLifecycle.publishedId})`;

	const rows = await db
		.select({
			documentId: eventEntities.id,
			slug: eventEntities.slug,
			title: schema.events.title,
		})
		.from(eventEntities)
		.innerJoin(eventLifecycle, eq(eventLifecycle.documentId, eventEntities.id))
		.innerJoin(schema.events, sql`${schema.events.id} = ${pickedVersion}`)
		.where(matchesAllTerms(query, schema.events.title))
		.orderBy(schema.events.title)
		.limit(limit);

	return rows.map((item) => {
		return {
			id: item.documentId,
			type: "website-content",
			label: item.title,
			description: "Event",
			href: `/dashboard/website/events/${item.slug}/edit`,
		};
	});
}

async function searchOpportunities(
	query: string,
	limit: number,
): Promise<Array<DashboardSearchResult>> {
	const opportunityEntities = alias(schema.entities, "dashboard_search_opportunity_entities");
	const opportunityLifecycle = alias(
		schema.documentLifecycle,
		"dashboard_search_opportunity_lifecycle",
	);
	const pickedVersion = sql`COALESCE(${opportunityLifecycle.draftId}, ${opportunityLifecycle.publishedId})`;

	const rows = await db
		.select({
			documentId: opportunityEntities.id,
			slug: opportunityEntities.slug,
			title: schema.opportunities.title,
		})
		.from(opportunityEntities)
		.innerJoin(opportunityLifecycle, eq(opportunityLifecycle.documentId, opportunityEntities.id))
		.innerJoin(schema.opportunities, sql`${schema.opportunities.id} = ${pickedVersion}`)
		.where(matchesAllTerms(query, schema.opportunities.title))
		.orderBy(schema.opportunities.title)
		.limit(limit);

	return rows.map((item) => {
		return {
			id: item.documentId,
			type: "website-content",
			label: item.title,
			description: "Opportunity",
			href: `/dashboard/website/opportunities/${item.slug}/edit`,
		};
	});
}

async function searchFundingCalls(
	query: string,
	limit: number,
): Promise<Array<DashboardSearchResult>> {
	const fundingCallEntities = alias(schema.entities, "dashboard_search_funding_call_entities");
	const fundingCallLifecycle = alias(
		schema.documentLifecycle,
		"dashboard_search_funding_call_lifecycle",
	);
	const pickedVersion = sql`COALESCE(${fundingCallLifecycle.draftId}, ${fundingCallLifecycle.publishedId})`;

	const rows = await db
		.select({
			documentId: fundingCallEntities.id,
			slug: fundingCallEntities.slug,
			title: schema.fundingCalls.title,
		})
		.from(fundingCallEntities)
		.innerJoin(fundingCallLifecycle, eq(fundingCallLifecycle.documentId, fundingCallEntities.id))
		.innerJoin(schema.fundingCalls, sql`${schema.fundingCalls.id} = ${pickedVersion}`)
		.where(matchesAllTerms(query, schema.fundingCalls.title))
		.orderBy(schema.fundingCalls.title)
		.limit(limit);

	return rows.map((item) => {
		return {
			id: item.documentId,
			type: "website-content",
			label: item.title,
			description: "Funding call",
			href: `/dashboard/website/funding-calls/${item.slug}/edit`,
		};
	});
}

async function searchDocumentsPolicies(
	query: string,
	limit: number,
): Promise<Array<DashboardSearchResult>> {
	const documentEntities = alias(schema.entities, "dashboard_search_document_entities");
	const documentLifecycle = alias(schema.documentLifecycle, "dashboard_search_document_lifecycle");
	const pickedVersion = sql`COALESCE(${documentLifecycle.draftId}, ${documentLifecycle.publishedId})`;

	const rows = await db
		.select({
			documentId: documentEntities.id,
			slug: documentEntities.slug,
			title: schema.documentsPolicies.title,
		})
		.from(documentEntities)
		.innerJoin(documentLifecycle, eq(documentLifecycle.documentId, documentEntities.id))
		.innerJoin(schema.documentsPolicies, sql`${schema.documentsPolicies.id} = ${pickedVersion}`)
		.where(matchesAllTerms(query, schema.documentsPolicies.title))
		.orderBy(schema.documentsPolicies.title)
		.limit(limit);

	return rows.map((item) => {
		return {
			id: item.documentId,
			type: "website-content",
			label: item.title,
			description: "Document or policy",
			href: `/dashboard/website/documents-policies/${item.slug}/edit`,
		};
	});
}

async function searchProjects(query: string, limit: number): Promise<Array<DashboardSearchResult>> {
	const projectEntities = alias(schema.entities, "dashboard_search_project_entities");
	const projectLifecycle = alias(schema.documentLifecycle, "dashboard_search_project_lifecycle");
	const pickedVersion = sql`COALESCE(${projectLifecycle.draftId}, ${projectLifecycle.publishedId})`;

	const rows = await db
		.select({
			documentId: projectEntities.id,
			slug: projectEntities.slug,
			name: schema.projects.name,
			acronym: schema.projects.acronym,
		})
		.from(projectEntities)
		.innerJoin(projectLifecycle, eq(projectLifecycle.documentId, projectEntities.id))
		.innerJoin(schema.projects, sql`${schema.projects.id} = ${pickedVersion}`)
		.where(matchesAllTerms(query, schema.projects.name, schema.projects.acronym))
		.orderBy(schema.projects.name)
		.limit(limit);

	return rows.map((item) => {
		return {
			id: item.documentId,
			type: "project",
			label: item.acronym ?? item.name,
			description: item.acronym != null ? `Project: ${item.name}` : "Project",
			href: `/dashboard/administrator/projects/${item.slug}/edit`,
		};
	});
}

async function searchOrganisationalUnits(
	query: string,
	limit: number,
): Promise<Array<DashboardSearchResult>> {
	const unitEntities = alias(schema.entities, "dashboard_search_unit_entities");
	const unitLifecycle = alias(schema.documentLifecycle, "dashboard_search_unit_lifecycle");
	const pickedVersion = sql`COALESCE(${unitLifecycle.draftId}, ${unitLifecycle.publishedId})`;

	const rows = await db
		.select({
			documentId: unitEntities.id,
			slug: unitEntities.slug,
			name: schema.organisationalUnits.name,
			acronym: schema.organisationalUnits.acronym,
			type: schema.organisationalUnitTypes.type,
		})
		.from(unitEntities)
		.innerJoin(unitLifecycle, eq(unitLifecycle.documentId, unitEntities.id))
		.innerJoin(schema.organisationalUnits, sql`${schema.organisationalUnits.id} = ${pickedVersion}`)
		.innerJoin(
			schema.organisationalUnitTypes,
			eq(schema.organisationalUnitTypes.id, schema.organisationalUnits.typeId),
		)
		.where(
			and(
				sql`${unitLifecycle.draftId} IS NOT NULL OR ${unitLifecycle.publishedId} IS NOT NULL`,
				matchesAllTerms(query, schema.organisationalUnits.name, schema.organisationalUnits.acronym),
			),
		)
		.orderBy(schema.organisationalUnits.name)
		.limit(limit);

	return rows.flatMap((item) => {
		const baseHref = organisationalUnitTypeHrefs[item.type];

		if (baseHref == null) {
			return [];
		}

		return {
			id: item.documentId,
			type: "organisational-unit",
			label: item.acronym ?? item.name,
			description:
				item.acronym != null
					? `${formatOrganisationalUnitType(item.type)}: ${item.name}`
					: formatOrganisationalUnitType(item.type),
			href: `${baseHref}/${item.slug}/edit`,
		};
	});
}
