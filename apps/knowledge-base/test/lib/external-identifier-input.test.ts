import * as v from "valibot";
import { describe, expect, it, vi } from "vitest";

import { UpdateEricActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/eric/_lib/update-eric.schema";
import { CreateCountryRoleActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/guided-forms/_lib/create-country-role.schema";
import { CreatePartnerInstitutionActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/guided-forms/_lib/create-partner-institution.schema";
import { CreateInstitutionActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/institutions/_lib/create-institution.schema";
import { UpdateInstitutionActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/institutions/_lib/update-institution.schema";
import { CreateNationalConsortiumActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/national-consortia/_lib/create-national-consortium.schema";
import { UpdateNationalConsortiumActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/national-consortia/_lib/update-national-consortium.schema";
import { CreatePersonActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/persons/_lib/create-person.schema";
import { UpdatePersonActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/persons/_lib/update-person.schema";

vi.mock("@/lib/navigation/navigation", () => {
	return { redirect: vi.fn() };
});

const orcidFields = [
	["create person", CreatePersonActionInputSchema.entries.orcid],
	["update person", UpdatePersonActionInputSchema.entries.orcid],
	["country role", CreateCountryRoleActionInputSchema.entries.orcid],
] as const;

const rorFields = [
	["create institution", CreateInstitutionActionInputSchema.entries.ror],
	["update institution", UpdateInstitutionActionInputSchema.entries.ror],
	["create national consortium", CreateNationalConsortiumActionInputSchema.entries.ror],
	["update national consortium", UpdateNationalConsortiumActionInputSchema.entries.ror],
	["update eric", UpdateEricActionInputSchema.entries.ror],
	["partner institution", CreatePartnerInstitutionActionInputSchema.entries.ror],
] as const;

describe.each(orcidFields)("orcid in the %s form", (_name, field) => {
	it.each([
		"0000-0002-1694-233X",
		"  0000-0002-1694-233x ",
		"https://orcid.org/0000-0002-1694-233X",
		"http://www.orcid.org/0000-0002-1694-233X/",
		"orcid.org/0000-0002-1694-233X",
	])("stores %j as url", (value) => {
		expect(v.parse(field, value)).toBe("https://orcid.org/0000-0002-1694-233X");
	});

	it.each([
		"Jane Doe",
		"0000-0002-1694",
		"https://example.org/0000-0002-1694-233X",
		"https://ror.org/03prydq77",
	])("rejects %j", (value) => {
		expect(v.safeParse(field, value).success).toBe(false);
	});

	it("stays optional", () => {
		expect(v.parse(field, undefined) ?? null).toBeNull();
	});
});

describe.each(rorFields)("ror in the %s form", (_name, field) => {
	it.each([
		"03prydq77",
		" 03PRYDQ77 ",
		"https://ror.org/03prydq77",
		"http://www.ror.org/03prydq77/",
		"ror.org/03prydq77",
	])("stores %j as url", (value) => {
		expect(v.parse(field, value)).toBe("https://ror.org/03prydq77");
	});

	it.each([
		"University of Vienna",
		"03prydq7",
		"https://example.org/03prydq77",
		"https://orcid.org/0000-0002-1694-233X",
	])("rejects %j", (value) => {
		expect(v.safeParse(field, value).success).toBe(false);
	});

	it("stays optional", () => {
		expect(v.parse(field, undefined) ?? null).toBeNull();
	});
});
