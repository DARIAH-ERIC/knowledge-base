import { randomBytes, randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";
import { createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { seedCampaign, seedUnit } from "@/test/lib/seed-relations";
import { withTransaction } from "@/test/lib/with-transaction";

const { currentTx, currentUser } = vi.hoisted(() => {
	const currentTx: { value: Transaction | null } = { value: null };
	const currentUser: { value: User | null } = { value: null };
	return { currentTx, currentUser };
});

/** Route the shared `db` the actions write through to the test's transaction. */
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

vi.mock("@/lib/auth/session", () => {
	const session = () =>
		Promise.resolve({
			user: currentUser.value,
			realUser: currentUser.value,
			isImpersonating: false,
		});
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

vi.mock("@/lib/navigation/navigation", () => {
	return { redirect: vi.fn() };
});

vi.mock("@/lib/webhook/dispatch-webhook", () => {
	return { dispatchWebhook: vi.fn().mockResolvedValue(undefined) };
});

const { upsertCampaignContributionAmountsAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/upsert-campaign-contribution-amounts.action");
const { upsertCampaignCountryThresholdsAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/upsert-campaign-country-thresholds.action");
const { upsertCampaignEventAmountsAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/upsert-campaign-event-amounts.action");
const { upsertCampaignServiceSizesAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/upsert-campaign-service-sizes.action");
const { upsertCampaignSocialMediaAmountsAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/upsert-campaign-social-media-amounts.action");

/** Signs in an admin, and runs `fn` in a transaction which is rolled back. */
async function withCampaign(
	status: "draft" | "open",
	fn: (tx: Transaction, campaignId: string) => Promise<void>,
): Promise<void> {
	await withTransaction(async (tx) => {
		const [row] = await tx
			.insert(schema.users)
			.values({
				email: `${randomUUID()}@example.com`,
				name: "test-admin",
				passwordHash: "not-a-real-hash",
				twoFactorRecoveryCode: randomBytes(16),
				role: "admin",
				isEmailVerified: true,
			})
			.returning();
		assert(row);

		const campaignId = await seedCampaign(tx);
		await tx
			.update(schema.reportingCampaigns)
			.set({ status })
			.where(eq(schema.reportingCampaigns.id, campaignId));

		currentTx.value = tx;
		currentUser.value = row as unknown as User;
		try {
			await fn(tx, campaignId);
		} finally {
			currentTx.value = null;
			currentUser.value = null;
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

const forms = [
	{
		name: "event",
		action: upsertCampaignEventAmountsAction,
		cleared: "small",
		kept: "large",
		async getAmounts(tx: Transaction, campaignId: string) {
			const rows = await tx.query.reportingCampaignEventAmounts.findMany({
				where: { campaignId },
			});
			return Object.fromEntries(rows.map((row) => [row.eventType, row.amount]));
		},
	},
	{
		name: "contribution",
		action: upsertCampaignContributionAmountsAction,
		cleared: "national_coordinator",
		kept: "is_chair_of_wg",
		async getAmounts(tx: Transaction, campaignId: string) {
			const rows = await tx.query.reportingCampaignContributionAmounts.findMany({
				where: { campaignId },
			});
			return Object.fromEntries(rows.map((row) => [row.roleType, row.amount]));
		},
	},
	{
		name: "social media",
		action: upsertCampaignSocialMediaAmountsAction,
		cleared: "website",
		kept: "other",
		async getAmounts(tx: Transaction, campaignId: string) {
			const rows = await tx.query.reportingCampaignSocialMediaAmounts.findMany({
				where: { campaignId },
			});
			return Object.fromEntries(rows.map((row) => [row.category, row.amount]));
		},
	},
	{
		name: "service",
		action: upsertCampaignServiceSizesAction,
		cleared: "core_amount",
		kept: "important_amount",
		async getAmounts(tx: Transaction, campaignId: string) {
			const rows = await tx.query.reportingCampaignServiceSizes.findMany({
				where: { campaignId },
			});
			return Object.fromEntries(rows.map((row) => [`${row.serviceSize}_amount`, row.amount]));
		},
	},
];

describe.each(forms)("$name amounts", (form) => {
	const { action, cleared, kept } = form;

	it("removes an amount which was cleared", async () => {
		await withCampaign("draft", async (tx, id) => {
			await action(createActionStateInitial(), toFormData({ id, [cleared]: "100", [kept]: "200" }));
			expect(await form.getAmounts(tx, id)).toEqual({ [cleared]: 100, [kept]: 200 });

			const state = await action(
				createActionStateInitial(),
				toFormData({ id, [cleared]: "", [kept]: "300" }),
			);

			expect(state.status).toBe("success");
			expect(await form.getAmounts(tx, id)).toEqual({ [kept]: 300 });
		});
	});

	it("does not remove amounts while the campaign is open", async () => {
		await withCampaign("open", async (tx, id) => {
			await action(createActionStateInitial(), toFormData({ id, [cleared]: "100", [kept]: "200" }));

			const state = await action(
				createActionStateInitial(),
				toFormData({ id, [cleared]: "", [kept]: "300" }),
			);

			expect(state.status).toBe("error");
			expect(await form.getAmounts(tx, id)).toEqual({ [cleared]: 100, [kept]: 200 });
		});
	});
});

describe("country thresholds", () => {
	it("removes a threshold which was cleared, but not one which was not in the form", async () => {
		await withCampaign("open", async (tx, id) => {
			const [cleared, kept, hidden] = [
				await seedUnit(tx, "country"),
				await seedUnit(tx, "country"),
				await seedUnit(tx, "country"),
			];
			await tx.insert(schema.reportingCampaignCountryThresholds).values(
				[cleared, kept, hidden].map((countryDocumentId) => {
					return { campaignId: id, countryDocumentId, amount: 100 };
				}),
			);

			const state = await upsertCampaignCountryThresholdsAction(
				createActionStateInitial(),
				toFormData({
					id,
					"countryDocumentIds.0": cleared,
					"countryDocumentIds.1": kept,
					[`amounts.${cleared}`]: "",
					[`amounts.${kept}`]: "300",
				}),
			);

			expect(state.status).toBe("success");
			const rows = await tx.query.reportingCampaignCountryThresholds.findMany({
				where: { campaignId: id },
			});
			expect(Object.fromEntries(rows.map((row) => [row.countryDocumentId, row.amount]))).toEqual({
				[kept]: 300,
				[hidden]: 100,
			});
		});
	});
});
