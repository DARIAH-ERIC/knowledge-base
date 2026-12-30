import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as EnvModule from "@/config/env.config";

const { getApiSession, marketplace } = vi.hoisted(() => {
	return { getApiSession: vi.fn(), marketplace: vi.fn<typeof fetch>() };
});

vi.mock("@/config/env.config", async (importOriginal) => {
	const actual = await importOriginal<typeof EnvModule>();
	return {
		...actual,
		env: { ...actual.env, SSHOC_MARKETPLACE_API_BASE_URL: "https://marketplace.example.com" },
	};
});

vi.mock("@/lib/auth/session", () => {
	return { getApiSession };
});

vi.mock("@/lib/server/api-rate-limit", () => {
	return { enforceApiGetRateLimit: vi.fn().mockResolvedValue(null) };
});

const { GET } = await import("@/app/api/sshoc-actors/options/route");

function get(search: string) {
	return GET(new NextRequest(`https://example.com/api/sshoc-actors/options?${search}`));
}

describe("the search for organisations in the SSHOC marketplace", () => {
	beforeEach(() => {
		getApiSession.mockReset().mockResolvedValue({ session: {}, user: { role: "user" } });
		marketplace.mockReset();
		vi.stubGlobal("fetch", marketplace);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("returns the requested page, with what tells similar names apart", async () => {
		marketplace.mockResolvedValue(
			Response.json({
				hits: 36,
				actors: [
					{
						id: 10860,
						name: "DARIAH-FR",
						externalIds: [],
						website: "http://www.dariah.fr",
						affiliations: [],
					},
					{ id: 3404, name: "DARIAH-EU", externalIds: [], affiliations: [] },
				],
			}),
		);

		const response = await get("q=dariah&limit=20&offset=20");

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			items: [
				{ id: "10860", name: "DARIAH-FR", description: "10860 · http://www.dariah.fr" },
				{ id: "3404", name: "DARIAH-EU", description: "3404" },
			],
			total: 36,
		});

		const [request] = marketplace.mock.calls[0]!;
		const url = new URL(request instanceof Request ? request.url : request);
		expect(url.origin + url.pathname).toBe("https://marketplace.example.com/api/actor-search");
		expect(Object.fromEntries(url.searchParams)).toEqual({ q: "dariah", page: "2", perpage: "20" });
	});

	it("reports when the marketplace cannot be reached", async () => {
		marketplace.mockResolvedValue(new Response(null, { status: 503 }));

		const response = await get("q=dariah");

		expect(response.status).toBe(502);
		// Someone is waiting for the answer, so there are no retries.
		expect(marketplace).toHaveBeenCalledOnce();
	});

	it("is only available when signed in", async () => {
		getApiSession.mockResolvedValue({ session: null });

		const response = await get("q=dariah");

		expect(response.status).toBe(401);
		expect(marketplace).not.toHaveBeenCalled();
	});
});
