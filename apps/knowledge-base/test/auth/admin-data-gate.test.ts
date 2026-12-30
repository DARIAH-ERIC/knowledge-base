import { describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";

vi.mock("next/navigation", () => {
	return {
		forbidden: () => {
			throw new Error("FORBIDDEN");
		},
	};
});

vi.mock("@/lib/navigation/navigation", () => {
	return {};
});

/** Not configured outside production, and nothing the gate should ever let a test reach. */
vi.mock("@/lib/mailchimp", () => {
	return { mailchimp: {} };
});

/** Any use of the database fails the test: the gate has to come before the first query. */
vi.mock("@/lib/db", async (importOriginal) => {
	const actual = await importOriginal<typeof DbModule>();
	const db = new Proxy(actual.db, {
		get() {
			throw new Error("QUERIED BEFORE THE GATE");
		},
	});
	return { ...actual, db };
});

type Loader = (user: { role: "admin" | "user" }, ...args: Array<unknown>) => Promise<unknown>;

const modules = import.meta.glob<Record<string, unknown>>([
	"@/lib/data/*.ts",
	"@/lib/admin-tasks/*.ts",
]);

const loaders: Array<[name: string, loader: Loader]> = [];

for (const load of Object.values(modules)) {
	for (const [name, value] of Object.entries(await load())) {
		if (name.endsWith("ForAdmin")) {
			loaders.push([name, value as Loader]);
		}
	}
}

/** Read or write data for admins only, so they have to be gated, and named accordingly. */
const adminOnly = [
	"cleanRichTextForAdmin",
	"deleteEmptyContentBlocksForAdmin",
	"deleteUnusedAssetsForAdmin",
	"deleteUnusedSocialMediaForAdmin",
	"discardDraftVersionForAdmin",
	"duplicateEntityForAdmin",
	"getAssetDownloadForAdmin",
	"getCountryMembershipFindingsForAdmin",
	"getCountryRolePreflightForAdmin",
	"getDataIntegrityFindingsForAdmin",
	"getDuplicateAssetGroupsForAdmin",
	"getEmptyContentBlocksForAdmin",
	"getEndCountryRolePreflightForAdmin",
	"getHeadingHierarchyFindingsForAdmin",
	"getInactiveUnitRelationFindingsForAdmin",
	"getMaintenanceEntityOptionsForAdmin",
	"getMutuallyExclusiveUnitRelationFindingsForAdmin",
	"getOpenCountryRoleAppointmentsForAdmin",
	"getPartnerInstitutionPreflightForAdmin",
	"getRetireUnitPreflightForAdmin",
	"getRichTextNeedingCleanupForAdmin",
	"getServiceOptionsForAdmin",
	"getUnitRelationRequirementFindingsForAdmin",
	"getUnusedAssetsForAdmin",
	"getUnusedSocialMediaForAdmin",
	"getTextLinkFindingsForAdmin",
	"getWebAddressFindingsForAdmin",
	"mergeDuplicateAssetsForAdmin",
	"mergeEntitiesForAdmin",
	"mergeServicesForAdmin",
	"mergeSocialMediaForAdmin",
	"publishVersionForAdmin",
	"updateEntitySlugForAdmin",
];

describe("admin data loaders", () => {
	it.each(adminOnly)("include %s", (name) => {
		expect(loaders.map(([loader]) => loader)).toContain(name);
	});

	it("are found by this test", () => {
		const names = loaders.map(([name]) => name);

		expect(names).toContain("getNewsForAdmin");
		expect(names).toContain("getNewsItemEditDataForAdmin");
		expect(names).toContain("getOrganisationalUnitEditDataForAdmin");
	});

	it.each(loaders)("%s refuses users who are not admins", async (_name, loader) => {
		await expect((async () => loader({ role: "user" }, {}, {}))()).rejects.toThrow("FORBIDDEN");
	});
});
