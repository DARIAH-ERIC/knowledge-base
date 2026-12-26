import { describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";

/**
 * A request can be crafted so that next.js renders a page without rendering its layouts. Calling
 * the page directly does the same, so these tests fail for a page which only its layout protects.
 */

/**
 * Accepts any query and rejects it a moment later. Pages load options shared with other forms next
 * to the gated data, so a query may well start, as long as the page is refused before it answers.
 */
const { createUnreachable } = vi.hoisted(() => {
	function createUnreachable(): unknown {
		const query: unknown = new Proxy(() => query, {
			apply: () => query,
			get: (_target, property) => {
				if (property === "then") {
					return (_resolve: unknown, reject: (error: Error) => void) => {
						setTimeout(() => {
							reject(new Error("QUERIED WITHOUT PERMISSION"));
						}, 20);
					};
				}

				return query;
			},
		});

		return query;
	}

	return { createUnreachable };
});

vi.mock("@/lib/auth", () => {
	const user = {
		id: "019b0000-0000-7000-8000-000000000000",
		role: "user",
		isEmailVerified: true,
		isTwoFactorRegistered: true,
	};

	return {
		auth: {
			getCurrentSession: () =>
				Promise.resolve({
					session: { id: "session", isTwoFactorVerified: true },
					user,
					realUser: user,
					isImpersonating: false,
				}),
		},
	};
});

vi.mock("next/navigation", () => {
	return {
		forbidden: () => {
			throw new Error("FORBIDDEN");
		},
		notFound: () => {
			throw new Error("NOT FOUND");
		},
	};
});

vi.mock("@/lib/navigation/navigation", () => {
	return {
		redirect: () => {
			throw new Error("REDIRECT");
		},
	};
});

vi.mock("next-intl/server", () => {
	return {
		getExtracted: vi.fn().mockResolvedValue((message: string) => message),
		getLocale: vi.fn().mockResolvedValue("en"),
	};
});

/** Not configured outside production. */
vi.mock("@/lib/mailchimp", () => {
	return { mailchimp: {} };
});

vi.mock("@/lib/db", async (importOriginal) => {
	const actual = await importOriginal<typeof DbModule>();
	return { ...actual, db: createUnreachable() };
});

vi.mock("@dariah-eric/database/client", () => {
	return { db: createUnreachable() };
});

type Page = (props: {
	params: Promise<Record<string, string>>;
	searchParams: Promise<Record<string, string>>;
}) => Promise<unknown>;

const modules = import.meta.glob<{ default: Page }>([
	"@/app/**/dashboard/administrator/**/page.tsx",
	"@/app/**/dashboard/website/**/page.tsx",
]);

/** Pages without data of their own, which have nothing to protect. */
const withoutData = new Set([
	/** Placeholder text. */
	"administrator/(index)",
	"administrator/administration",
	"website/(index)",
	/** Only redirects. */
	"administrator/reporting-campaigns/[id]/edit",
]);

/** Return a screen component, which loads the report through a check of its own. */
const screens = /^administrator\/(?:country|working-group)-reports\/\[id\]\/edit\/.+/;

const pages = Object.entries(modules)
	.map(([path, load]): [name: string, load: () => Promise<{ default: Page }>] => [
		path.replace(/^.*\/dashboard\//, "").replace("/page.tsx", ""),
		load,
	])
	.filter(([name]) => !withoutData.has(name) && !screens.test(name));

describe("admin pages without their layouts", () => {
	it("are found by this test", () => {
		expect(pages.length).toBeGreaterThan(100);
	});

	it.each(pages)(
		"%s refuses users who are not admins",
		{ timeout: 30_000 },
		async (_name, load) => {
			const { default: page } = await load();

			await expect(
				(async () =>
					page({
						params: Promise.resolve({
							id: "019b0000-0000-7000-8000-000000000000",
							locale: "en",
							slug: "slug",
						}),
						searchParams: Promise.resolve({}),
					}))(),
			).rejects.toThrow("FORBIDDEN");
		},
	);
});
