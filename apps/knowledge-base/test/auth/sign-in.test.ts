import { randomBytes, randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import { createUserWithPassword } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";
import { createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { withTransaction } from "@/test/lib/with-transaction";

const { cookieStore, currentTx, sendEmail } = vi.hoisted(() => {
	const cookieStore = new Map<string, string>();
	const currentTx: { value: Transaction | null } = { value: null };
	const sendEmail = vi.fn();
	return { cookieStore, currentTx, sendEmail };
});

/** The auth service reads and writes the shared `db`, so route it to the test's transaction. */
vi.mock("@/lib/db", async (importOriginal) => {
	const actual = await importOriginal<typeof DbModule>();
	const db = new Proxy(actual.db, {
		get(target, property) {
			const executor = currentTx.value ?? target;
			const value: unknown = Reflect.get(executor, property);
			return typeof value === "function"
				? (value as (...args: Array<unknown>) => unknown).bind(executor)
				: value;
		},
	});
	return { ...actual, db };
});

vi.mock("@/lib/email", () => {
	return { email: { sendEmail } };
});

vi.mock("next/headers", () => {
	return {
		cookies: () =>
			Promise.resolve({
				get: (name: string) => {
					const value = cookieStore.get(name);
					return value != null ? { value } : undefined;
				},
				set: (name: string, value: string) => cookieStore.set(name, value),
				// What next.js does when a page deletes a cookie while rendering.
				delete: () => {
					throw new Error("Cookies can only be modified in a Server Action or Route Handler.");
				},
			}),
		headers: () => Promise.resolve(new Headers()),
	};
});

vi.mock("next-intl/server", () => {
	return {
		getLocale: vi.fn().mockResolvedValue("en"),
		getExtracted: vi.fn().mockResolvedValue((key: string) => key),
	};
});

vi.mock("@dariah-eric/next-lib/rate-limiter", () => {
	return { globalPostRequestRateLimit: vi.fn().mockResolvedValue(true) };
});

vi.mock("@/lib/navigation/navigation", () => {
	return {
		redirect: ({ href }: { href: string }) => {
			throw new Error(`REDIRECT ${href}`);
		},
	};
});

vi.mock("@/lib/server/get-user-facing-error-message", () => {
	const getUserFacingErrorMessage = (value: Error) => Promise.resolve(value.message);
	return { getUserFacingErrorMessage };
});

const { auth } = await import("@/lib/auth");
const { forgotPasswordAction } =
	await import("@/app/(app)/[locale]/(auth)/auth/forgot-password/_lib/forgot-password.action");
const { signInAction } =
	await import("@/app/(app)/[locale]/(auth)/auth/sign-in/_lib/sign-in.action");
const { verifyEmailAction } =
	await import("@/app/(app)/[locale]/(auth)/auth/verify-email/_lib/verify-email.action");

const password = "correct horse battery staple";

interface TestUser {
	id: string;
	email: string;
}

async function withUser(
	{ isEmailVerified }: { isEmailVerified: boolean },
	fn: (tx: Transaction, user: TestUser) => Promise<void>,
): Promise<void> {
	await withTransaction(async (tx) => {
		currentTx.value = tx;

		try {
			const user = await createUserWithPassword({
				db: tx,
				email: `Jane.Doe-${randomUUID()}@Example.com`,
				encryptionKey: randomBytes(16),
				name: "test-user",
				password,
			});
			await tx.update(schema.users).set({ isEmailVerified }).where(eq(schema.users.id, user.id));

			await fn(tx, user);
		} finally {
			currentTx.value = null;
		}
	});
}

function toFormData(values: Record<string, string>): FormData {
	const formData = new FormData();
	for (const [key, value] of Object.entries(values)) {
		formData.set(key, value);
	}
	return formData;
}

beforeEach(() => {
	cookieStore.clear();
	sendEmail.mockReset();
});

/** An address can only be used for one account, however it is spelled. */
describe("an email address in another case than the account's", () => {
	it("can be used to sign in", async () => {
		await withUser({ isEmailVerified: true }, async (_tx, user) => {
			const result = await signInAction(
				createActionStateInitial(),
				toFormData({ email: user.email.toLowerCase(), password }),
			);

			expect(result).toMatchObject({ message: "REDIRECT /auth/two-factor/setup" });
		});
	});

	it("can be used to reset the password", async () => {
		await withUser({ isEmailVerified: true }, async (_tx, user) => {
			const result = await forgotPasswordAction(
				createActionStateInitial(),
				toFormData({ email: user.email.toUpperCase() }),
			);

			expect(result).toMatchObject({ message: "REDIRECT /auth/reset-password/verify-email" });
			// Sent to the address on record, not to the one which was typed in.
			expect(sendEmail).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({ to: user.email }),
			);
		});
	});

	it("still needs the right password", async () => {
		await withUser({ isEmailVerified: true }, async (_tx, user) => {
			const result = await signInAction(
				createActionStateInitial(),
				toFormData({ email: user.email.toLowerCase(), password: `${password}!` }),
			);

			expect(result).toMatchObject({ message: "Incorrect password." });
		});
	});
});

describe("email verification", () => {
	async function signInUnverified(user: TestUser) {
		const session = await auth.createSession(user.id);
		await auth.setSessionCookie(session.token, session.expiresAt);
		const request = await auth.createEmailVerificationRequest(user.id, user.email);
		await auth.setEmailVerificationRequestCookie(request.token, request.expiresAt);
		return request;
	}

	it("does not fail when the code was requested again in another browser", async () => {
		await withUser({ isEmailVerified: false }, async (_tx, user) => {
			await signInUnverified(user);
			await auth.createEmailVerificationRequest(user.id, user.email);

			// Called by the page, which offers to send another code then.
			expect(await auth.getEmailVerificationRequestFromRequest()).toBeNull();
		});
	});

	it("accepts the code which is sent when the previous one has expired", async () => {
		await withUser({ isEmailVerified: false }, async (tx, user) => {
			const request = await signInUnverified(user);
			await tx
				.update(schema.emailVerificationRequests)
				.set({ expiresAt: new Date(Date.now() - 1000) })
				.where(eq(schema.emailVerificationRequests.id, request.id));

			const result = await verifyEmailAction(
				createActionStateInitial(),
				toFormData({ code: request.code }),
			);
			expect(result).toMatchObject({
				message: "The verification code was expired. We sent another code to your inbox.",
			});

			const next = await tx.query.emailVerificationRequests.findFirst({
				where: { userId: user.id },
				columns: { id: true },
			});
			assert(next);
			expect(await auth.getEmailVerificationRequestFromRequest()).toMatchObject({ id: next.id });
		});
	});
});
