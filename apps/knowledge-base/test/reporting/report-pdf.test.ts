import { extractText } from "unpdf";
import { describe, expect, it } from "vitest";

import { type ReportBlock, createReportPdf } from "@/app/api/reporting/_lib/report-pdf";

const names = [
	["Croatian", "Ivan Perić, Željka Šošić"],
	["Czech", "Jiří Dvořák, Ústav pro jazyk český"],
	["Hungarian", "Győző Szűcs"],
	["Polish", "Uniwersytet Łódzki, Stanisław Źdźbło"],
	["Romanian", "Ștefan Țurcanu"],
	["Turkish", "Ayşegül Işık, İzmir"],
	["Greek", "Ακαδημία Αθηνών"],
	["Cyrillic", "Българска академия на науките"],
	["French and German", "Françoise Müller, Straße 5"],
] as const;

/** The text a reader of the document sees, or copies from it. Line breaks count as spaces. */
async function getText(subject: string, blocks: Array<ReportBlock>): Promise<string> {
	const pdf = await createReportPdf(
		{ subject, meta: ["Report 2025"], brand: { logoPng: null, name: "Unit", acronym: null } },
		blocks,
	);
	const { text } = await extractText(new Uint8Array(pdf), { mergePages: true });

	return text.normalize("NFC").replaceAll(/\s+/g, " ");
}

describe("createReportPdf", () => {
	it.each(names)("keeps %s names readable in normal and bold text", async (_language, name) => {
		const text = await getText("Country", [
			{
				kind: "itemList",
				items: [{ primary: `Bold ${name} end`, secondary: `Normal ${name} end` }],
			},
		]);

		expect(text).toContain(`Bold ${name} end`);
		expect(text).toContain(`Normal ${name} end`);
	});

	it("keeps names readable in every part of a report", async () => {
		const name = "Łódź";
		const parts = [
			"heading",
			"label",
			"value",
			"trailing",
			"title",
			"subtitle",
			"badge",
			"kpi",
			"empty",
			"cost",
			"question",
			"answer",
			"paragraph",
		] as const;
		const of = (part: (typeof parts)[number]) => `${part}-${name}`;

		const text = await getText(`subject-${name}`, [
			{ kind: "heading", text: of("heading") },
			{ kind: "definitionList", rows: [{ label: of("label"), value: of("value") }] },
			{ kind: "itemList", items: [{ primary: "Item", trailing: of("trailing") }] },
			{
				kind: "cards",
				cards: [
					{
						title: of("title"),
						subtitle: of("subtitle"),
						badge: of("badge"),
						kpis: [{ label: of("kpi"), value: "1" }],
					},
					{ title: "Without values", kpis: [], emptyLabel: of("empty") },
				],
			},
			{
				kind: "costTable",
				total: { label: "Total", value: "€1,000" },
				threshold: { label: "Threshold", value: "€500" },
				lines: [{ label: of("cost"), total: "€1,000" }],
				emptyLabel: "None",
			},
			{ kind: "qa", items: [{ question: of("question"), answer: of("answer") }] },
			{ kind: "paragraphs", paragraphs: [{ text: of("paragraph") }] },
		]);

		expect(text).toContain(`subject-${name}`);
		for (const part of parts) {
			expect(text).toContain(of(part));
		}
		expect(text).toContain("€1,000");
	});
});
