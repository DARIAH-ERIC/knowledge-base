import { randomBytes, randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";
import { createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import {
	seedCampaign,
	seedPersonDocument,
	seedPersonRelation,
	seedUnit,
} from "@/test/lib/seed-relations";
import { withTransaction } from "@/test/lib/with-transaction";

/**
 * The report actions check the status of a report before they open their transaction. These tests
 * change it in between, like a request of another user would, and expect the action to notice.
 *
 * `db` is routed to the test's transaction (the actions' own `db.transaction` calls nest as
 * savepoints), so everything is rolled back with it. `beforeMutate` runs once, right before the
 * action opens its transaction. Any other use of `db` while the action's transaction is open is
 * recorded in `outsideTransaction`: it would take a second connection from the pool.
 */
const { state, after } = vi.hoisted(() => {
	const state: {
		tx: Transaction | null;
		user: User | null;
		beforeMutate: (() => Promise<void>) | null;
		isMutating: boolean;
		outsideTransaction: Array<string>;
	} = { tx: null, user: null, beforeMutate: null, isMutating: false, outsideTransaction: [] };
	return { state, after: vi.fn() };
});

vi.mock("@/lib/db", async (importOriginal) => {
	const actual = await importOriginal<typeof DbModule>();
	const db = new Proxy(actual.db, {
		get(target, property) {
			const executor = state.tx ?? target;

			if (state.tx != null && property === "transaction") {
				const tx = state.tx;
				return async (fn: (tx: Transaction) => Promise<unknown>) => {
					const { beforeMutate } = state;
					state.beforeMutate = null;
					await beforeMutate?.();
					state.isMutating = true;
					try {
						return await tx.transaction(fn);
					} finally {
						state.isMutating = false;
					}
				};
			}

			if (state.isMutating) {
				state.outsideTransaction.push(String(property));
			}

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
	return { after };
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

const { submitCountryReportAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/reporting/country-reports/_lib/submit-country-report.action");
const { confirmCountryReportAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/reporting/country-reports/_lib/confirm-country-report.action");
const { updateCountryReportContributorsAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/reporting/country-reports/_lib/update-country-report-contributors.action");
const { submitWorkingGroupReportAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/reporting/working-group-reports/_lib/submit-working-group-report.action");
const { confirmWorkingGroupReportAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/reporting/working-group-reports/_lib/confirm-working-group-report.action");
const { updateWorkingGroupReportDataAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/reporting/working-group-reports/_lib/update-working-group-report-data.action");

type Tx = Transaction;
type ReportStatus = (typeof schema.reportStatusEnum)[number];

const notEditable =
	"This report can no longer be edited, because it was submitted or its campaign was closed. Refresh the page.";
const notSubmittable =
	"Only a draft report in an open campaign can be submitted. Refresh the page and try again.";
const notAcceptable = "Only a submitted report can be accepted. Refresh the page and try again.";

const reportTypes = [
	{
		name: "country report",
		unitType: "country",
		role: "national_coordinator",
		table: schema.countryReports,
		submit: submitCountryReportAction,
		confirm: confirmCountryReportAction,
		edit: updateCountryReportContributorsAction,
		editedField: "totalContributors",
		async insert(tx: Tx, campaignId: string, documentId: string, status: ReportStatus) {
			return tx
				.insert(schema.countryReports)
				.values({ campaignId, countryDocumentId: documentId, status })
				.returning({ id: schema.countryReports.id });
		},
		async read(tx: Tx, id: string) {
			const row = await tx.query.countryReports.findFirst({ where: { id } });
			return { status: row?.status, value: row?.totalContributors };
		},
	},
	{
		name: "working group report",
		unitType: "working_group",
		role: "is_chair_of",
		table: schema.workingGroupReports,
		submit: submitWorkingGroupReportAction,
		confirm: confirmWorkingGroupReportAction,
		edit: updateWorkingGroupReportDataAction,
		editedField: "numberOfMembers",
		async insert(tx: Tx, campaignId: string, documentId: string, status: ReportStatus) {
			return tx
				.insert(schema.workingGroupReports)
				.values({ campaignId, workingGroupDocumentId: documentId, status })
				.returning({ id: schema.workingGroupReports.id });
		},
		async read(tx: Tx, id: string) {
			const row = await tx.query.workingGroupReports.findFirst({ where: { id } });
			return { status: row?.status, value: row?.numberOfMembers };
		},
	},
] as const;

function toFormData(values: Record<string, string>): FormData {
	const formData = new FormData();
	for (const [key, value] of Object.entries(values)) {
		formData.set(key, value);
	}
	return formData;
}

beforeEach(() => {
	after.mockClear();
	state.outsideTransaction = [];
});

describe.each(reportTypes)("status races of a $name", (report) => {
	/** Seeds a report in an open campaign, and signs in someone who may edit and submit it. */
	async function withReport(
		options: Readonly<{ status: ReportStatus; role: "admin" | "user" }>,
		fn: (context: {
			tx: Tx;
			id: string;
			setStatus: (status: ReportStatus) => Promise<void>;
			closeCampaign: () => Promise<void>;
		}) => Promise<void>,
	): Promise<void> {
		await withTransaction(async (tx) => {
			const campaignId = await seedCampaign(tx);
			const documentId = await seedUnit(tx, report.unitType);
			const personDocumentId = await seedPersonDocument(tx);
			await seedPersonRelation(tx, {
				personDocumentId,
				organisationalUnitDocumentId: documentId,
				role: report.role,
			});
			const [row] = await report.insert(tx, campaignId, documentId, options.status);
			assert(row);
			const { id } = row;
			const [user] = await tx
				.insert(schema.users)
				.values({
					email: `${randomUUID()}@example.com`,
					name: "test-user",
					passwordHash: "not-a-real-hash",
					twoFactorRecoveryCode: randomBytes(16),
					role: options.role,
					isEmailVerified: true,
				})
				.returning({ id: schema.users.id });
			assert(user);

			state.tx = tx;
			state.user = {
				id: user.id,
				role: options.role,
				personDocumentId: options.role === "admin" ? null : personDocumentId,
				organisationalUnitDocumentId: null,
			} as unknown as User;

			try {
				await fn({
					tx,
					id,
					async setStatus(status) {
						await tx.update(report.table).set({ status }).where(eq(report.table.id, id));
					},
					async closeCampaign() {
						await tx
							.update(schema.reportingCampaigns)
							.set({ status: "closed" })
							.where(eq(schema.reportingCampaigns.id, campaignId));
					},
				});
			} finally {
				state.tx = null;
				state.user = null;
				state.beforeMutate = null;
			}
		});
	}

	it("submits, and only uses the connection of its transaction", async () => {
		await withReport({ status: "draft", role: "user" }, async ({ tx, id }) => {
			const result = await report.submit(createActionStateInitial(), toFormData({ id }));

			expect(result.status, JSON.stringify(result)).toBe("success");
			expect((await report.read(tx, id)).status).toBe("submitted");
			expect(after).toHaveBeenCalledOnce();
			expect(state.outsideTransaction).toEqual([]);
		});
	});

	it("does not set an accepted report back to submitted, or notify again", async () => {
		await withReport({ status: "draft", role: "user" }, async ({ tx, id, setStatus }) => {
			state.beforeMutate = () => setStatus("accepted");
			const result = await report.submit(createActionStateInitial(), toFormData({ id }));

			expect(result).toMatchObject({ status: "error", message: notSubmittable });
			expect((await report.read(tx, id)).status).toBe("accepted");
			expect(after).not.toHaveBeenCalled();
		});
	});

	it("does not submit after the campaign was closed", async () => {
		await withReport({ status: "draft", role: "user" }, async ({ tx, id, closeCampaign }) => {
			state.beforeMutate = closeCampaign;
			const result = await report.submit(createActionStateInitial(), toFormData({ id }));

			expect(result).toMatchObject({ status: "error", message: notSubmittable });
			expect((await report.read(tx, id)).status).toBe("draft");
		});
	});

	it("accepts a submitted report, and only uses the connection of its transaction", async () => {
		await withReport({ status: "submitted", role: "admin" }, async ({ tx, id }) => {
			const result = await report.confirm(createActionStateInitial(), toFormData({ id }));

			expect(result.status, JSON.stringify(result)).toBe("success");
			expect((await report.read(tx, id)).status).toBe("accepted");
			expect(state.outsideTransaction).toEqual([]);
		});
	});

	it("does not accept a report which was set back to draft", async () => {
		await withReport({ status: "submitted", role: "admin" }, async ({ tx, id, setStatus }) => {
			state.beforeMutate = () => setStatus("draft");
			const result = await report.confirm(createActionStateInitial(), toFormData({ id }));

			expect(result).toMatchObject({ status: "error", message: notAcceptable });
			expect((await report.read(tx, id)).status).toBe("draft");
		});
	});

	it("saves an edit of a draft report", async () => {
		await withReport({ status: "draft", role: "user" }, async ({ tx, id }) => {
			const result = await report.edit(
				createActionStateInitial(),
				toFormData({ id, [report.editedField]: "7" }),
			);

			expect(result.status, JSON.stringify(result)).toBe("success");
			expect((await report.read(tx, id)).value).toBe(7);
			expect(state.outsideTransaction).toEqual([]);
		});
	});

	it("does not save an edit after the report was submitted", async () => {
		await withReport({ status: "draft", role: "user" }, async ({ tx, id, setStatus }) => {
			state.beforeMutate = () => setStatus("submitted");
			const result = await report.edit(
				createActionStateInitial(),
				toFormData({ id, [report.editedField]: "7" }),
			);

			expect(result).toMatchObject({ status: "error", message: notEditable });
			expect((await report.read(tx, id)).value).toBeNull();
		});
	});

	it("does not save an edit after the campaign was closed", async () => {
		await withReport({ status: "draft", role: "user" }, async ({ tx, id, closeCampaign }) => {
			state.beforeMutate = closeCampaign;
			const result = await report.edit(
				createActionStateInitial(),
				toFormData({ id, [report.editedField]: "7" }),
			);

			expect(result).toMatchObject({ status: "error", message: notEditable });
			expect((await report.read(tx, id)).value).toBeNull();
		});
	});

	it("still lets admins edit a submitted report", async () => {
		await withReport({ status: "submitted", role: "admin" }, async ({ tx, id }) => {
			const result = await report.edit(
				createActionStateInitial(),
				toFormData({ id, [report.editedField]: "7" }),
			);

			expect(result.status, JSON.stringify(result)).toBe("success");
			expect((await report.read(tx, id)).value).toBe(7);
		});
	});
});
