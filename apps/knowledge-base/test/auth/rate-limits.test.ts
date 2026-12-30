import { createActionStateInitial } from "@dariah-eric/next-lib/actions";
import {
	globalBucket,
	globalGetRequestRateLimit,
	globalPostRequestRateLimit,
} from "@dariah-eric/next-lib/rate-limiter";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as EnvModule from "@/config/env.config";

const { requestHeaders } = vi.hoisted(() => {
	return { requestHeaders: new Headers() };
});

vi.mock("next/headers", () => {
	return { headers: () => Promise.resolve(requestHeaders) };
});

vi.mock("next-intl/server", () => {
	return {
		getLocale: vi.fn().mockResolvedValue("en"),
		getExtracted: vi.fn().mockResolvedValue((key: string) => key),
	};
});

vi.mock("@/lib/navigation/navigation", () => {
	return {};
});

vi.mock("@/config/env.config", async (importOriginal) => {
	const actual = await importOriginal<typeof EnvModule>();
	return { ...actual, env: { ...actual.env, AUTH_SIGN_UP: "enabled" } };
});

const { auth } = await import("@/lib/auth");
const { forgotPasswordAction } =
	await import("@/app/(app)/[locale]/(auth)/auth/forgot-password/_lib/forgot-password.action");
const { signInAction } =
	await import("@/app/(app)/[locale]/(auth)/auth/sign-in/_lib/sign-in.action");
const { signUpAction } =
	await import("@/app/(app)/[locale]/(auth)/auth/sign-up/_lib/sign-up.action");

let count = 0;
let address: string;

/** A client which nothing was counted for yet, with a request which already had forwarded addresses. */
beforeEach(() => {
	count += 1;
	address = `192.0.2.${String(count)}`;
	requestHeaders.set("x-forwarded-for", `127.0.0.1, 198.51.100.1, ${address}`);
});

describe("limits per client", () => {
	it.each([
		["signing in", signInAction, auth.signInIpBucket],
		["signing up", signUpAction, auth.signUpIpBucket],
		["resetting a password", forgotPasswordAction, auth.passwordResetEmailIpBucket],
	])("apply to %s with forwarded addresses chosen by the client", async (_name, action, bucket) => {
		bucket.consume(address, bucket.max);

		const state = await action(createActionStateInitial(), new FormData());

		expect(state).toMatchObject({ status: "error", message: "Too many requests." });
	});

	it("do not count requests for an address chosen by the client", async () => {
		auth.signInIpBucket.consume("198.51.100.1", auth.signInIpBucket.max);

		const state = await signInAction(createActionStateInitial(), new FormData());

		expect(state).toMatchObject({ status: "error", message: "Invalid or missing fields." });
	});

	it.each([
		["get", globalGetRequestRateLimit],
		["post", globalPostRequestRateLimit],
	])(
		"apply to all %s requests with forwarded addresses chosen by the client",
		async (_name, isAllowed) => {
			globalBucket.consume(address, globalBucket.max);

			expect(await isAllowed()).toBe(false);
		},
	);
});
