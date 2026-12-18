/**
 * Sortable columns of the admin list screens. Shared by each screen and its JSON export route, so a
 * download accepts exactly the sorts the screen offers.
 */
export const adminListSorts = {
	countries: { defaultSort: "name", validSorts: ["name", "status"] },
	governanceBodies: { defaultSort: "name", validSorts: ["acronym", "name"] },
	institutionRelations: {
		defaultSort: "institutionName",
		validSorts: [
			"institutionName",
			"statusType",
			"relatedUnitName",
			"relatedUnitType",
			"durationStart",
			"durationEnd",
		],
	},
	institutions: { defaultSort: "name", validSorts: ["name"] },
	internalServices: { defaultSort: "name", validSorts: ["name", "type", "status"] },
	nationalConsortia: { defaultSort: "name", validSorts: ["name", "country"] },
	personRelations: {
		defaultSort: "personName",
		validSorts: [
			"personName",
			"roleType",
			"organisationalUnitType",
			"organisationalUnitName",
			"durationStart",
			"durationEnd",
		],
	},
	persons: { defaultSort: "name", validSorts: ["name", "email", "orcid"] },
	projectPartners: {
		defaultSort: "projectName",
		validSorts: ["projectName", "roleType", "unitName", "unitType", "durationStart", "durationEnd"],
	},
	projects: { defaultSort: "name", validSorts: ["name", "acronym", "funding", "scope"] },
	socialMedia: { defaultSort: "name", validSorts: ["name", "type"] },
	sshocServices: {
		defaultSort: "name",
		validSorts: [
			"name",
			"type",
			"status",
			"sshocMarketplaceId",
			"serviceOwners",
			"serviceProviders",
		],
	},
	workingGroups: { defaultSort: "name", validSorts: ["name"] },
} as const;
