import { randomBytes, randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { withTransaction } from "@/test/lib/with-transaction";

/** The auth service reads and writes the shared `db`, so route it to the test's transaction. */
const { cookieStore, currentTx } = vi.hoisted(() => {
	const cookieStore = new Map<string, string>();
	const currentTx: { value: Transaction | null } = { value: null };
	return { cookieStore, currentTx };
});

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

vi.mock("@/lib/auth/session", () => {
	return {};
});

vi.mock("@/lib/server/get-user-facing-error-message", () => {
	const getUserFacingErrorMessage = (value: Error) => Promise.resolve(value.message);
	return { getUserFacingErrorMessage };
});

const { auth } = await import("@/lib/auth");
const { verifyPasswordResetEmailAction } =
	await import("@/app/(app)/[locale]/(auth)/auth/reset-password/verify-email/_lib/verify-password-reset-email.action");

async function withResetSession(
	fn: (
		tx: Transaction,
		session: Awaited<ReturnType<typeof auth.createPasswordResetSession>>,
	) => Promise<void>,
): Promise<void> {
	await withTransaction(async (tx) => {
		currentTx.value = tx;
		cookieStore.clear();

		try {
			const [user] = await tx
				.insert(schema.users)
				.values({
					email: `${randomUUID()}@example.com`,
					name: "test-user",
					passwordHash: "not-a-real-hash",
					twoFactorRecoveryCode: randomBytes(16),
					role: "user",
					isEmailVerified: true,
				})
				.returning({ id: schema.users.id, email: schema.users.email });
			assert(user);

			const session = await auth.createPasswordResetSession(user.id, user.email);
			await auth.setPasswordResetSessionCookie(session.token, session.expiresAt);

			await fn(tx, session);
		} finally {
			currentTx.value = null;
		}
	});
}

function getStoredSession(tx: Transaction, id: string) {
	return tx.query.passwordResetSessions.findFirst({
		where: { id },
		columns: { isEmailVerified: true },
	});
}

function submitCode(code: string) {
	const formData = new FormData();
	formData.set("code", code);
	return verifyPasswordResetEmailAction(createActionStateInitial(), formData);
}

describe("password reset session expiry", () => {
	it("accepts a session which has not expired", async () => {
		await withResetSession(async (_tx, session) => {
			const result = await auth.validatePasswordResetSessionFromRequest();

			expect(result.session?.id).toBe(session.id);
		});
	});

	it("rejects and deletes an expired session, whatever cookie the client still sends", async () => {
		await withResetSession(async (tx, session) => {
			await tx
				.update(schema.passwordResetSessions)
				.set({ expiresAt: new Date(Date.now() - 1000) })
				.where(eq(schema.passwordResetSessions.id, session.id));

			const result = await auth.validatePasswordResetSessionFromRequest();

			expect(result).toEqual({ session: null, user: null });
			expect(await getStoredSession(tx, session.id)).toBeUndefined();
		});
	});
});

describe("password reset email verification", () => {
	it("verifies the session when the code was sent to the account's address", async () => {
		await withResetSession(async (tx, session) => {
			const result = await submitCode(session.code);

			expect(result).toMatchObject({ message: "REDIRECT /auth/reset-password/two-factor" });
			expect(await getStoredSession(tx, session.id)).toEqual({ isEmailVerified: true });
		});
	});

	it("leaves the session unverified when the account's address has changed since", async () => {
		await withResetSession(async (tx, session) => {
			await tx
				.update(schema.users)
				.set({ email: `${randomUUID()}@example.com` })
				.where(eq(schema.users.id, session.userId));

			const result = await submitCode(session.code);

			expect(result).toMatchObject({ message: "Please restart the process." });
			expect(await getStoredSession(tx, session.id)).toEqual({ isEmailVerified: false });
		});
	});
});
