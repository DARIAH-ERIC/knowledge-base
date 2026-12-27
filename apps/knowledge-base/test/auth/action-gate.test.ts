import type { SessionValidationResult } from "@dariah-eric/auth";
import * as v from "valibot";
import { describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import { createCommandAction } from "@/lib/server/create-command-action";
import { createMutationAction } from "@/lib/server/create-mutation-action";
import { createServerAction } from "@/lib/server/create-server-action";

/** Every server action is an endpoint of its own, so each one has to refuse callers by itself. */

const { current, unreachable } = vi.hoisted(() => {
	const current: { value: unknown } = { value: null };
	/** Accepts any query and rejects it, so an action which is not refused fails its test. */
	const unreachable: unknown = new Proxy(() => unreachable, {
		apply: () => unreachable,
		get: (_target, property) => {
			if (property === "then") {
				return (_resolve: unknown, reject: (error: Error) => void) => {
					reject(new Error("QUERIED WITHOUT PERMISSION"));
				};
			}

			return unreachable;
		},
	});

	return { current, unreachable };
});

vi.mock("@/lib/auth", () => {
	return { auth: { getCurrentSession: () => Promise.resolve(current.value) } };
});

vi.mock("@/lib/db", async (importOriginal) => {
	const actual = await importOriginal<typeof DbModule>();
	return { ...actual, db: unreachable };
});

vi.mock("@/lib/navigation/navigation", () => {
	return {
		/** Has the digest of the real error, which the action wrappers pass on to next.js. */
		redirect: ({ href }: { href: string }) => {
			throw Object.assign(new Error(`REDIRECT ${href}`), {
				digest: `NEXT_REDIRECT;replace;${href};307;`,
			});
		},
	};
});

vi.mock("next-intl/server", () => {
	return {
		getExtracted: vi.fn().mockResolvedValue((message: string) => message),
		getLocale: vi.fn().mockResolvedValue("en"),
	};
});

vi.mock("next/cache", () => {
	return { revalidatePath: vi.fn() };
});

vi.mock("next/server", () => {
	return { after: vi.fn() };
});

vi.mock("@dariah-eric/next-lib/rate-limiter", () => {
	return { globalPostRequestRateLimit: vi.fn().mockResolvedValue(true) };
});

/** Not configured outside production. */
vi.mock("@/lib/mailchimp", () => {
	return { mailchimp: {} };
});

const signedOut = {
	isImpersonating: false,
	realUser: null,
	session: null,
	user: null,
} satisfies SessionValidationResult;

function signInAsUser(): void {
	const user = {
		id: "019b0000-0000-7000-8000-000000000000",
		role: "user",
		isEmailVerified: true,
		isTwoFactorRegistered: true,
	};

	current.value = {
		isImpersonating: false,
		realUser: user,
		session: { id: "session", isTwoFactorVerified: true },
		user,
	};
}

type Action = (...args: Array<unknown>) => Promise<unknown>;

const modules = import.meta.glob<Record<string, unknown>>([
	"@/app/**/*.action.ts",
	"@/lib/**/*.action.ts",
]);

/** For visitors, or for sessions which are still being set up. They do their own checks. */
const publicActions = [
	/\/\(auth\)\/auth\//,
	/\/\(default\)\/contact\//,
	/\/lib\/auth\/(?:sign-out|stop-impersonation)\.action/,
];

/**
 * For every signed-in user. What they may change depends on their units and reports, which the
 * actions check themselves. An action which is missing here is expected to be for admins only.
 */
const signedInActions = [
	/\/dashboard\/(?:countries|profile|reporting|working-groups)\//,
	/\/dashboard\/_lib\/(?:create|get|update)-delegated-person\.action/,
	/\/dashboard\/_lib\/(?:create|delete-linked|update-linked)-social-media\.action/,
	/\/dashboard\/administrator\/_lib\/(?:create|end|update)-contribution\.action/,
	/\/dashboard\/administrator\/contributions\/_lib\/delete-contribution\.action/,
	/\/dashboard\/website\/assets\/_lib\/upload-image\.action/,
];

const adminOnly: Array<[name: string, action: Action]> = [];
const signedInOnly: Array<[name: string, action: Action]> = [];

for (const [path, load] of Object.entries(modules)) {
	if (publicActions.some((pattern) => pattern.test(path))) {
		continue;
	}

	const actions = signedInActions.some((pattern) => pattern.test(path)) ? signedInOnly : adminOnly;

	for (const [name, value] of Object.entries(await load())) {
		if (typeof value === "function") {
			actions.push([name, value as Action]);
		}
	}
}

function call(action: Action): Promise<unknown> {
	return action({ status: "initial" }, new FormData());
}

describe("server actions", () => {
	it("are found by this test", () => {
		expect(adminOnly.length).toBeGreaterThan(150);
		expect(signedInOnly.length).toBeGreaterThan(40);
	});

	it.each(adminOnly)("%s refuses users who are not admins", async (_name, action) => {
		signInAsUser();

		await expect(call(action)).rejects.toThrow("REDIRECT /dashboard");
	});

	it.each(signedInOnly)("%s refuses visitors who are not signed in", async (_name, action) => {
		current.value = signedOut;

		await expect(call(action)).rejects.toThrow("REDIRECT /auth/sign-in");
	});
});

/** `as never`, so that the same calls can be made before and after `access` exists. */
describe("access declared by a server action", () => {
	const audit = { action: "update", subjectType: "news" };
	const mutate = () => Promise.resolve({ subjectId: "id" });

	const factories: Array<[name: string, create: (options: object) => Action]> = [
		[
			"createServerAction",
			(options) =>
				createServerAction(options as never, () =>
					Promise.resolve({ status: "success" } as never),
				) as Action,
		],
		[
			"createMutationAction",
			(options) =>
				createMutationAction({
					...options,
					audit,
					mutate,
					schema: v.object({}),
				} as never) as Action,
		],
		[
			"createCommandAction",
			(options) => createCommandAction({ ...options, audit, mutate } as never) as Action,
		],
	];

	it.each(factories)("%s refuses users for admin access", async (_name, create) => {
		signInAsUser();

		await expect(call(create({ access: "admin" }))).rejects.toThrow("REDIRECT /dashboard");
	});

	it.each(factories)("%s refuses visitors for signed-in access", async (_name, create) => {
		current.value = signedOut;

		await expect(call(create({ access: "signed-in" }))).rejects.toThrow("REDIRECT /auth/sign-in");
	});

	it.each(factories)("%s refuses everyone when access is missing", async (_name, create) => {
		signInAsUser();

		await expect(
			(async () => {
				await call(create({}));
			})(),
		).rejects.toThrow("access");
	});
});

/** Checked by the type checker: these stop compiling when leaving `access` out is allowed. */
describe("access left out of a server action", () => {
	const audit = { action: "update", subjectType: "news" } as const;
	const mutate = () => Promise.resolve({ subjectId: "id" });

	it("does not compile", () => {
		expect(() =>
			// @ts-expect-error -- `access` is mandatory.
			createServerAction({}, (state) => Promise.resolve(state)),
		).toThrow("access");
		expect(() =>
			// @ts-expect-error -- `access` is mandatory.
			createMutationAction({ audit, mutate, schema: v.object({}) }),
		).toThrow("access");
		expect(() =>
			// @ts-expect-error -- `access` is mandatory.
			createCommandAction({ audit, mutate }),
		).toThrow("access");
	});
});
