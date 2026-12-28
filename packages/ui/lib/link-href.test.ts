import { assert, describe, test } from "vitest";

import { normalizeLinkHref } from "@/lib/link-href";

describe("normalizeLinkHref", () => {
	test.each([
		["example.com", "https://example.com"],
		[" www.example.com/a?b=c#d ", "https://www.example.com/a?b=c#d"],
		["example.com:8080/a", "https://example.com:8080/a"],
		["österreich.at", "https://österreich.at"],
		["someone@example.com", "mailto:someone@example.com"],
	])("completes %s", (value, expected) => {
		assert.strictEqual(normalizeLinkHref(value), expected);
	});

	test.each([
		"https://example.com",
		"http://example.com",
		"mailto:someone@example.com",
		"mailto:123@example.com",
		"tel:+431234567",
		"tel:01234567",
		"/about",
		"/files/example.pdf",
		"#contact",
		"?page=2",
		"../about",
		"//example.com",
		"localhost:3000",
		"about",
		"",
	])("keeps %s", (value) => {
		assert.strictEqual(normalizeLinkHref(value), value);
	});
});
