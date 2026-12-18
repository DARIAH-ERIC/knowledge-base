import { describe, expect, it } from "vitest";

import { getResourceIntensiveServiceIds } from "@/app/(app)/[locale]/(dashboard)/dashboard/reporting/country-reports/_lib/resource-intensive-services";
import { getCountryReportServiceSeedIds } from "@/lib/data/report-services";

describe("country report service membership", () => {
	it("seeds the distinct union of consortium and carried services", () => {
		const ids = getCountryReportServiceSeedIds(
			[
				{ id: "consortium-only", name: "Consortium service" },
				{ id: "shared", name: "Shared service" },
			],
			[
				{ id: "shared", name: "Shared service" },
				{ id: "carried-only", name: "Carried service" },
			],
		);

		expect(ids).toEqual(["consortium-only", "shared", "carried-only"]);
	});

	it("supports reports with no service candidates", () => {
		expect(getCountryReportServiceSeedIds([], [])).toEqual([]);
	});
});

describe("resource-intensive services", () => {
	const memberships = [
		{ serviceId: "a", isCore: false },
		{ serviceId: "b", isCore: false },
		{ serviceId: "core", isCore: true },
	];

	it("returns the marked services of the report", () => {
		expect(getResourceIntensiveServiceIds(memberships, { a: "on", b: "on" })).toEqual(
			new Set(["a", "b"]),
		);
	});

	it("ignores marks on core services and on services outside the report", () => {
		expect(
			getResourceIntensiveServiceIds(memberships, { a: "on", core: "on", forged: "on" }),
		).toEqual(new Set(["a"]));
	});

	it("supports a save without marks", () => {
		expect(getResourceIntensiveServiceIds(memberships, undefined)).toEqual(new Set());
	});
});
