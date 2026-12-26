import type { SessionValidationResult, User } from "@dariah-eric/auth";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const { current } = vi.hoisted(() => {
	const current: { value: SessionValidationResult | null } = { value: null };
	return { current };
});

vi.mock("@/lib/auth", () => {
	return { auth: { getCurrentSession: () => Promise.resolve(current.value) } };
});

vi.mock("@/lib/navigation/navigation", () => {
	return { redirect: vi.fn() };
});

vi.mock("@/lib/server/api-rate-limit", () => {
	return { enforceApiGetRateLimit: vi.fn().mockResolvedValue(null) };
});

/** Not configured outside production. */
vi.mock("@/lib/mailchimp", () => {
	return { mailchimp: {} };
});

vi.mock("@/lib/data/licenses", () => {
	return { getLicenseOptions: vi.fn().mockResolvedValue([]) };
});

type Handler = (
	request: NextRequest,
	context: { params: Promise<Record<string, string>> },
) => Promise<Response>;

const modules = import.meta.glob<{ GET?: Handler }>("@/app/api/**/route.ts");

const routes: Array<[name: string, handler: Handler]> = [];

for (const [path, load] of Object.entries(modules)) {
	/** Called by a scheduler with a secret of its own, not with a session. */
	if (path.includes("/admin-tasks/")) {
		continue;
	}

	const { GET } = await load();

	if (GET != null) {
		routes.push([path.replace(/^.*\/app\/api\//, "").replace("/route.ts", ""), GET]);
	}
}

const user: User = {
	id: "019b0000-0000-7000-8000-000000000000",
	email: "user@example.com",
	name: "User",
	role: "admin",
	canManageAdmins: false,
	isEmailVerified: true,
	isTwoFactorRegistered: true,
	personDocumentId: null,
	organisationalUnitDocumentId: null,
};

function signIn(
	overrides: {
		isTwoFactorVerified?: boolean;
		realUser?: Partial<User>;
		user?: Partial<User>;
	} = {},
): void {
	current.value = {
		session: {
			id: "session",
			secretHash: Buffer.from(""),
			expiresAt: new Date(Date.now() + 1000),
			isTwoFactorVerified: overrides.isTwoFactorVerified ?? true,
			impersonatedUserId: null,
			impersonationExpiresAt: null,
		},
		user: { ...user, ...overrides.user },
		realUser: { ...user, ...overrides.realUser },
		isImpersonating: overrides.user != null,
	};
}

async function request(name: string): Promise<number> {
	const handler = routes.find((route) => route[0] === name)?.[1];
	const response = await handler!(new NextRequest(`http://localhost/api/${name}`), {
		params: Promise.resolve({ id: user.id }),
	});

	return response.status;
}

describe("api routes", () => {
	it("are found by this test", () => {
		expect(routes.length).toBeGreaterThan(30);
	});

	it.each(routes)("%s refuses a session which has not passed two-factor", async (name) => {
		signIn({ isTwoFactorVerified: false });

		expect(await request(name)).toBe(401);
	});

	it("accept a session once two-factor is verified", async () => {
		signIn();

		expect(await request("licenses")).toBe(200);
	});

	it.each([
		["two-factor is not set up", { isTwoFactorRegistered: false }],
		["the email address is not verified", { isEmailVerified: false }],
	])("refuse a session while %s", async (_description, realUser) => {
		signIn({ realUser });

		expect(await request("licenses")).toBe(401);
	});

	it("judge the account that signed in, not the impersonated one", async () => {
		signIn({ user: { role: "user", isTwoFactorRegistered: false, isEmailVerified: false } });

		expect(await request("licenses")).toBe(200);
	});
});
