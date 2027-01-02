import { randomBytes, randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";
import { createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { withTransaction } from "@/test/lib/with-transaction";

/**
 * These actions check a rule before they open their transaction. The tests change the data in
 * between, like a request of another admin would, and expect the action to notice.
 *
 * `db` is routed to the test's transaction (the actions' own `db.transaction` calls nest as
 * savepoints), so everything is rolled back with it. `beforeMutate` runs once, right before the
 * action opens its transaction.
 */
const { state } = vi.hoisted(() => {
	const state: {
		tx: Transaction | null;
		user: User | null;
		beforeMutate: (() => Promise<unknown>) | null;
	} = { tx: null, user: null, beforeMutate: null };
	return { state };
});

vi.mock("@/lib/db", async (importOriginal) => {
	const actual = await importOriginal<typeof DbModule>();
	const db = new Proxy(actual.db, {
		get(target, property) {
			const { tx } = state;
			if (tx != null && property === "transaction") {
				return async (fn: (tx: Transaction) => Promise<unknown>) => {
					const { beforeMutate } = state;
					state.beforeMutate = null;
					await beforeMutate?.();
					return tx.transaction(fn);
				};
			}
			const executor = tx ?? target;
			const value: unknown = Reflect.get(executor, property);
			return typeof value === "function"
				? (value as (...args: Array<unknown>) => unknown).bind(executor)
				: value;
		},
	});
	return { ...actual, db };
});

vi.mock("@/lib/auth/session", () => {
	const session = () =>
		Promise.resolve({ user: state.user, realUser: state.user, isImpersonating: false });
	return { assertAuthenticated: session, assertAdmin: session };
});

vi.mock("next/server", () => {
	return { after: vi.fn() };
});

vi.mock("next/cache", () => {
	return { revalidatePath: vi.fn() };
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

/** The actions redirect on success; a no-op lets them return their state instead. */
vi.mock("@/lib/navigation/navigation", () => {
	return { redirect: vi.fn() };
});

/** Whether all amounts are set is covered by the tests of the campaign actions. */
vi.mock(
	"@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/campaign-readiness",
	() => {
		return { checkCampaignReadyToOpen: vi.fn().mockResolvedValue(undefined) };
	},
);

const { launchReportingCampaignAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/launch-reporting-campaign.action");
const { deleteUserAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/users/_lib/delete-user.action");
const { updateUserAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/users/_lib/update-user.action");

type Tx = Transaction;

const lastManager = "At least one admin user must be allowed to manage admin accounts.";

async function seedManager(tx: Tx) {
	const [user] = await tx
		.insert(schema.users)
		.values({
			email: `${randomUUID()}@example.com`,
			name: "test-admin",
			passwordHash: "not-a-real-hash",
			twoFactorRecoveryCode: randomBytes(16),
			role: "admin",
			canManageAdmins: true,
			isEmailVerified: true,
		})
		.returning();
	assert(user);
	return user;
}

/** Signs in an admin. They and `other` are the only ones who can manage admin accounts. */
async function withManagers(
	fn: (context: {
		tx: Tx;
		other: schema.User;
		removeOwnPrivilege: () => Promise<unknown>;
	}) => Promise<void>,
): Promise<void> {
	await withTransaction(async (tx) => {
		await tx
			.update(schema.users)
			.set({ canManageAdmins: false })
			.where(eq(schema.users.canManageAdmins, true));
		const current = await seedManager(tx);
		const other = await seedManager(tx);

		state.tx = tx;
		state.user = current as unknown as User;
		try {
			await fn({
				tx,
				other,
				// What the other admin does in the meantime.
				removeOwnPrivilege: () =>
					tx
						.update(schema.users)
						.set({ canManageAdmins: false })
						.where(eq(schema.users.id, current.id)),
			});
		} finally {
			state.tx = null;
			state.user = null;
			state.beforeMutate = null;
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

describe("launching a campaign", () => {
	async function withCampaigns(
		fn: (context: {
			tx: Tx;
			id: string;
			otherId: string;
			open: (id: string) => Promise<unknown>;
		}) => Promise<void>,
	): Promise<void> {
		await withManagers(async ({ tx }) => {
			await tx
				.update(schema.reportingCampaigns)
				.set({ status: "closed" })
				.where(eq(schema.reportingCampaigns.status, "open"));
			const year = 4000 + Math.floor(Math.random() * 5000);
			const [campaign, other] = await tx
				.insert(schema.reportingCampaigns)
				.values([
					{ year, status: "draft" },
					{ year: year + 1, status: "draft" },
				])
				.returning({ id: schema.reportingCampaigns.id });
			assert(campaign);
			assert(other);
			await fn({
				tx,
				id: campaign.id,
				otherId: other.id,
				open: (id) =>
					tx
						.update(schema.reportingCampaigns)
						.set({ status: "open" })
						.where(eq(schema.reportingCampaigns.id, id)),
			});
		});
	}

	async function getStatus(tx: Tx, id: string) {
		const campaign = await tx.query.reportingCampaigns.findFirst({ where: { id } });
		return campaign?.status;
	}

	it("opens the campaign", async () => {
		await withCampaigns(async ({ tx, id }) => {
			const result = await launchReportingCampaignAction(
				createActionStateInitial(),
				toFormData({ id }),
			);

			expect(result.status, JSON.stringify(result)).toBe("success");
			expect(await getStatus(tx, id)).toBe("open");
		});
	});

	it("refuses when another campaign was launched in the meantime", async () => {
		await withCampaigns(async ({ tx, id, otherId, open }) => {
			state.beforeMutate = () => open(otherId);
			const result = await launchReportingCampaignAction(
				createActionStateInitial(),
				toFormData({ id }),
			);

			expect(result).toMatchObject({
				status: "error",
				message: "Another campaign is still open. Close it before launching another campaign.",
			});
			expect(await getStatus(tx, id)).toBe("draft");
		});
	});

	it("refuses when the campaign itself was launched in the meantime", async () => {
		await withCampaigns(async ({ id, open }) => {
			state.beforeMutate = () => open(id);
			const result = await launchReportingCampaignAction(
				createActionStateInitial(),
				toFormData({ id }),
			);

			expect(result).toMatchObject({ status: "error", message: "Campaign cannot be launched." });
		});
	});
});

describe("the last admin who can manage admin accounts", () => {
	function demote(user: schema.User) {
		return updateUserAction(
			createActionStateInitial(),
			toFormData({ id: user.id, name: user.name, email: user.email, role: "admin" }),
		);
	}

	async function getUser(tx: Tx, id: string) {
		return tx.query.users.findFirst({ where: { id } });
	}

	it("lets an admin remove the privilege of another one", async () => {
		await withManagers(async ({ tx, other }) => {
			const result = await demote(other);

			expect(result.status, JSON.stringify(result)).toBe("success");
			expect((await getUser(tx, other.id))?.canManageAdmins).toBe(false);
		});
	});

	it("keeps the privilege when the other admin lost it in the meantime", async () => {
		await withManagers(async ({ tx, other, removeOwnPrivilege }) => {
			state.beforeMutate = removeOwnPrivilege;
			const result = await demote(other);

			expect(result).toMatchObject({ status: "error", message: lastManager });
			expect((await getUser(tx, other.id))?.canManageAdmins).toBe(true);
		});
	});

	it("is not deleted when the other admin lost the privilege in the meantime", async () => {
		await withManagers(async ({ tx, other, removeOwnPrivilege }) => {
			state.beforeMutate = removeOwnPrivilege;
			const result = await deleteUserAction(other.id);

			expect(result).toMatchObject({ status: "error", message: lastManager });
			expect(await getUser(tx, other.id)).toBeDefined();
		});
	});
});
