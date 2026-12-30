import { describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { matchesAllTerms, splitSearchTerms } from "@/lib/db/search";
import { sql } from "@/lib/db/sql";

describe("splitSearchTerms", () => {
	it("splits on whitespace", () => {
		expect(splitSearchTerms("clarin eric")).toEqual(["clarin", "eric"]);
	});

	it("treats punctuation as a separator", () => {
		// A comma the user may or may not type must not change the terms.
		expect(splitSearchTerms("Culture, Innovation")).toEqual(["Culture", "Innovation"]);
		expect(splitSearchTerms("CLARIN-ERIC")).toEqual(["CLARIN", "ERIC"]);
		expect(splitSearchTerms("services / tools")).toEqual(["services", "tools"]);
		expect(splitSearchTerms("R&D")).toEqual(["R", "D"]);
	});

	it("does not split names at their accents", () => {
		expect(splitSearchTerms("Dvořák".normalize("NFD"))).toHaveLength(1);
	});

	it("drops empty terms from surrounding or repeated separators", () => {
		expect(splitSearchTerms("  spaced   out  ")).toEqual(["spaced", "out"]);
		expect(splitSearchTerms(",-&")).toEqual([]);
		expect(splitSearchTerms("")).toEqual([]);
	});
});

describe("matchesAllTerms", () => {
	async function matches(query: string, value: string): Promise<boolean> {
		const result = await db.execute<{ matches: boolean }>(
			sql`SELECT ${matchesAllTerms(query, sql`${value}::text`)} AS matches`,
		);
		return result.rows[0]!.matches;
	}

	it.each([
		["Łódź", "Uniwersytet Łódzki, Łódź"],
		["Tromsø", "Universitetet i Tromsø"],
		["Straße", "Institut Lange Straße"],
		["Đorđe", "Đorđe Petrović"],
		["Ærø", "Ærø Museum"],
		["Dvořák", "Jiří Dvořák"],
		["Işık", "Ayşegül Işık"],
		["Ακαδημία", "Ακαδημία Αθηνών"],
		["академия", "Българска академия на науките"],
	])("finds %s when typed as stored", async (query, value) => {
		expect(await matches(query, value)).toBe(true);
	});

	it.each([
		["lodz", "Łódź"],
		["tromso", "Tromsø"],
		["strasse", "Straße"],
		["ŁÓDŹ", "Łódź"],
		["dvorak", "Dvořák"],
		["Dvorák", "Dvorak"],
	])("finds %s in %s", async (query, value) => {
		expect(await matches(query, value)).toBe(true);
	});

	it("finds names whose accents are stored or typed as separate characters", async () => {
		expect(await matches("Dvořák".normalize("NFD"), "Dvořák".normalize("NFC"))).toBe(true);
		expect(await matches("Dvořák".normalize("NFC"), "Dvořák".normalize("NFD"))).toBe(true);
	});

	it("ignores the order of terms, punctuation and the spelling of `&`", async () => {
		expect(await matches("innovation culture", "Culture, Innovation")).toBe(true);
		expect(await matches("R and D", "R&D")).toBe(true);
		expect(await matches("R&D", "R and D")).toBe(true);
	});

	it("does not find names without every term", async () => {
		expect(await matches("Łódź Kraków", "Łódź")).toBe(false);
		expect(await matches("Αθηνών", "Българска академия")).toBe(false);
		expect(await matches("a%c", "abd")).toBe(false);
	});
});
