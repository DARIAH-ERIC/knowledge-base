import { randomBytes, randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import type { User } from "@dariah-eric/auth";
import * as schema from "@dariah-eric/database/schema";
import { type ActionState, createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { Result } from "better-result";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as EnvModule from "@/config/env.config";
import type * as DbModule from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { entityTypeId, seedUnit, seedUnitRelation } from "@/test/lib/seed-relations";
import { withTransaction } from "@/test/lib/with-transaction";

/**
 * The website keeps what it reads from the api until the dashboard tells it which slices of the
 * data changed (see `@dariah-eric/cache-tags`). These tests run an action together with the work it
 * defers until after the response, and look at the request the website would receive.
 */
const { afterCallbacks, currentTx, currentUser, request, syncWebsiteDocumentForEntity } =
	vi.hoisted(() => {
		const currentTx: { value: Transaction | null } = { value: null };
		const currentUser: { value: User | null } = { value: null };
		const afterCallbacks: Array<() => Promise<void> | void> = [];
		return {
			afterCallbacks,
			currentTx,
			currentUser,
			request: vi.fn(),
			syncWebsiteDocumentForEntity: vi.fn(),
		};
	});

/** The actions write through the shared `db`: route it to the test's transaction. */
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

vi.mock("@/config/env.config", async (importOriginal) => {
	const actual = await importOriginal<typeof EnvModule>();
	return {
		...actual,
		env: {
			...actual.env,
			REVALIDATION_WEBHOOK_URL: "https://website.example.com/api/revalidate",
			REVALIDATION_WEBHOOK_SECRET: "test-secret",
		},
	};
});

vi.mock("@dariah-eric/request", () => {
	return { request };
});

vi.mock("@/lib/search/website-index", () => {
	return {
		deleteWebsiteDocument: vi.fn(),
		getWebsiteDocumentDescriptorByEntityId: vi.fn().mockResolvedValue(null),
		syncWebsiteDocumentForEntity,
	};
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
	return {
		after: (callback: () => Promise<void> | void) => {
			afterCallbacks.push(callback);
		},
	};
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

const { createCountryRoleAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/guided-forms/_lib/create-country-role.action");
const { createPartnerInstitutionAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/guided-forms/_lib/create-partner-institution.action");
const { retireUnitAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/guided-forms/_lib/retire-unit.action");
const { deleteInstitutionAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/institutions/_lib/delete-institution.action");
const { publishInstitutionAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/institutions/_lib/publish-institution.action");
const { updateInstitutionAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/institutions/_lib/update-institution.action");
const { mergeEntitiesAction } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_lib/merge-entities.action");
const { createPublishedDocument, ensureDraftVersion, publishVersionForAdmin } =
	await import("@/lib/data/entity-lifecycle");
const { organisationalUnitsLifecycleAdapter } =
	await import("@/lib/data/organisational-units.lifecycle-adapter");
const { nationalCoordinatorCommitteeSlug } = await import("@/lib/data/governance-body-slugs");
const { saveAndPublishIntent } = await import("@/lib/form-intent");
const { dispatchWebhook } = await import("@/lib/webhook/dispatch-webhook");

beforeEach(() => {
	afterCallbacks.length = 0;
	request.mockReset().mockResolvedValue(Result.ok());
	syncWebsiteDocumentForEntity.mockReset().mockResolvedValue(undefined);
});

/** Runs `fn` signed in as an administrator, in a rolled-back transaction the actions share. */
async function withAdmin(fn: (tx: Transaction) => Promise<void>): Promise<void> {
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
			.returning({ id: schema.users.id });
		assert(row);
		currentTx.value = tx;
		currentUser.value = { id: row.id, role: "admin" } as unknown as User;
		try {
			await fn(tx);
		} finally {
			currentTx.value = null;
			currentUser.value = null;
		}
	});
}

/** The slices of data the website was told to load again. */
function getRefreshedTags(): Array<string> {
	return request.mock.calls.flatMap(
		([, options]) => (options as { body: { tags: Array<string> } }).body.tags,
	);
}

async function runAction(action: () => Promise<ActionState>): Promise<Array<string>> {
	const state = await action();
	expect(state.status, JSON.stringify(state)).toBe("success");
	for (const callback of afterCallbacks) {
		await callback();
	}
	return getRefreshedTags();
}

function toFormData(values: Record<string, string>): FormData {
	const formData = new FormData();
	for (const [key, value] of Object.entries(values)) {
		formData.set(key, value);
	}
	return formData;
}

async function getOrSeedUnitBySlug(
	tx: Transaction,
	type: "eric" | "governance_body",
	slug: string,
): Promise<string> {
	const existing = await tx.query.entities.findFirst({
		where: { slug, typeId: await entityTypeId(tx, "organisational_units") },
		columns: { id: true },
	});
	return existing?.id ?? seedUnit(tx, type, slug);
}

async function getPageTypeId(tx: Transaction): Promise<string> {
	const type = await tx.query.entityTypes.findFirst({
		where: { type: "pages" },
		columns: { id: true },
	});
	assert(type);
	return type.id;
}

describe("the partner institution form", () => {
	/** An existing institution is not published by the form, but its new relations are public. */
	it("refreshes members and partners when an existing institution is chosen", async () => {
		await withAdmin(async (tx) => {
			await getOrSeedUnitBySlug(tx, "eric", "dariah-eu");
			const country = await seedUnit(tx, "country");
			const institution = await seedUnit(tx, "institution");

			const submit = () =>
				createPartnerInstitutionAction(
					createActionStateInitial(),
					toFormData({
						institutionDocumentId: institution,
						name: "Existing institution",
						countryDocumentId: country,
						locatedInStart: "2024-01-01",
						statusType: "is_partner_institution_of",
						statusStart: "2024-01-01",
					}),
				);

			expect(await runAction(submit)).toContain("members-partners");

			// Everything is recorded already the second time, so there is nothing to refresh.
			request.mockClear();
			afterCallbacks.length = 0;
			expect(await runAction(submit)).toStrictEqual([]);
		});
	});
});

describe("the retire form", () => {
	it("refreshes the working groups when a working group is retired", async () => {
		await withAdmin(async (tx) => {
			const eric = await getOrSeedUnitBySlug(tx, "eric", "dariah-eu");
			const group = await seedUnit(tx, "working_group");
			await seedUnitRelation(tx, {
				unitDocumentId: group,
				relatedUnitDocumentId: eric,
				status: "is_part_of",
			});
			const relation = await tx.query.organisationalUnitsRelations.findFirst({
				where: { unitDocumentId: group },
				columns: { id: true },
			});
			assert(relation);

			const tags = await runAction(() =>
				retireUnitAction(
					createActionStateInitial(),
					toFormData({
						unitDocumentId: group,
						end: "2024-12-31",
						"unitRelationIds.0": relation.id,
					}),
				),
			);

			expect(tags).toContain("working-groups");
		});
	});
});

describe("the country role form", () => {
	async function appoint(tx: Transaction, intent?: string): Promise<string> {
		await getOrSeedUnitBySlug(tx, "governance_body", nationalCoordinatorCommitteeSlug);
		const country = await seedUnit(tx, "country");
		const name = `Test Coordinator ${randomUUID()}`;

		await runAction(() =>
			createCountryRoleAction(
				createActionStateInitial(),
				toFormData({
					name,
					sortName: name,
					countryDocumentId: country,
					roleType: "national_coordinator",
					start: "2024-01-01",
					...(intent != null ? { intent } : {}),
				}),
			),
		);

		const [person] = await tx
			.select({ documentId: schema.entityVersions.entityId })
			.from(schema.persons)
			.innerJoin(schema.entityVersions, eq(schema.entityVersions.id, schema.persons.id))
			.where(eq(schema.persons.name, name))
			.limit(1);
		assert(person);
		return person.documentId;
	}

	it("adds a new person to the website search when they are published", async () => {
		await withAdmin(async (tx) => {
			const person = await appoint(tx, saveAndPublishIntent);

			expect(syncWebsiteDocumentForEntity).toHaveBeenCalledWith(person);
		});
	});

	it("leaves the website search alone when the person stays a draft", async () => {
		await withAdmin(async (tx) => {
			await appoint(tx);

			expect(syncWebsiteDocumentForEntity).not.toHaveBeenCalled();
		});
	});
});

describe("merging two records", () => {
	async function mergePages(tx: Transaction, isInNavigation: boolean): Promise<Array<string>> {
		const typeId = await getPageTypeId(tx);
		const source = await createPublishedDocument(tx, typeId, `merge-src-${randomUUID()}`);
		const target = await createPublishedDocument(tx, typeId, `merge-tgt-${randomUUID()}`);
		if (isInNavigation) {
			const [menu] = await tx
				.insert(schema.navigationMenus)
				.values({ name: `test-menu-${randomUUID()}` })
				.returning({ id: schema.navigationMenus.id });
			assert(menu);
			await tx
				.insert(schema.navigationItems)
				.values({ menuId: menu.id, label: "Page", entityId: source.documentId });
		}

		return runAction(() => mergeEntitiesAction(source.documentId, target.documentId));
	}

	it("refreshes the navigation when one of its items now links to the record that is kept", async () => {
		await withAdmin(async (tx) => {
			expect(await mergePages(tx, true)).toEqual(expect.arrayContaining(["pages", "navigation"]));
		});
	});

	/** The navigation is part of every page of the website. */
	it("leaves the navigation alone when none of its items linked to the merged record", async () => {
		await withAdmin(async (tx) => {
			expect(await mergePages(tx, false)).toStrictEqual(["pages"]);
		});
	});
});

/**
 * Project pages show the name, ROR and website of their partners. Institutions change far more
 * often than that, and refreshing projects refreshes every one of them.
 */
describe("project partners", () => {
	async function seedPublishedInstitution(
		tx: Transaction,
		{ isPartner }: { isPartner: boolean },
	): Promise<string> {
		const institution = await seedUnit(tx, "institution");
		await publishVersionForAdmin(
			{ role: "admin" },
			tx,
			institution,
			organisationalUnitsLifecycleAdapter,
		);

		if (isPartner) {
			const [type, role] = await Promise.all([
				tx.query.entityTypes.findFirst({ where: { type: "projects" }, columns: { id: true } }),
				tx.query.projectRoles.findFirst({ columns: { id: true } }),
			]);
			assert(type);
			assert(role);
			const project = await createPublishedDocument(tx, type.id, `project-${randomUUID()}`);
			await tx.insert(schema.projectsToOrganisationalUnits).values({
				projectDocumentId: project.documentId,
				unitDocumentId: institution,
				roleId: role.id,
			});
		}

		return institution;
	}

	async function publishWith(
		tx: Transaction,
		institution: string,
		changes: Partial<schema.OrganisationalUnitInput>,
	): Promise<Array<string>> {
		const draftId = await ensureDraftVersion(tx, institution, organisationalUnitsLifecycleAdapter);
		await tx
			.update(schema.organisationalUnits)
			.set(changes)
			.where(eq(schema.organisationalUnits.id, draftId));

		return runAction(() => publishInstitutionAction(institution));
	}

	it("refreshes projects when a partner is published with a new name", async () => {
		await withAdmin(async (tx) => {
			const institution = await seedPublishedInstitution(tx, { isPartner: true });

			expect(await publishWith(tx, institution, { name: "New name" })).toContain("projects");
		});
	});

	it("refreshes projects when a partner is published with another account", async () => {
		await withAdmin(async (tx) => {
			const institution = await seedPublishedInstitution(tx, { isPartner: true });
			const draftId = await ensureDraftVersion(
				tx,
				institution,
				organisationalUnitsLifecycleAdapter,
			);
			const type = await tx.query.socialMediaTypes.findFirst({
				where: { type: "website" },
				columns: { id: true },
			});
			assert(type);
			const [website] = await tx
				.insert(schema.socialMedia)
				.values({ name: "Website", url: "https://example.com", typeId: type.id })
				.returning({ id: schema.socialMedia.id });
			assert(website);
			await tx
				.insert(schema.organisationalUnitsToSocialMedia)
				.values({ organisationalUnitId: draftId, socialMediaId: website.id });

			expect(await runAction(() => publishInstitutionAction(institution))).toContain("projects");
		});
	});

	it("refreshes projects when a partner is renamed with the form", async () => {
		await withAdmin(async (tx) => {
			const institution = await seedPublishedInstitution(tx, { isPartner: true });
			const draftId = await ensureDraftVersion(
				tx,
				institution,
				organisationalUnitsLifecycleAdapter,
			);

			const tags = await runAction(() =>
				updateInstitutionAction(
					createActionStateInitial(),
					toFormData({
						id: draftId,
						documentId: institution,
						name: "New name",
						intent: saveAndPublishIntent,
					}),
				),
			);

			expect(tags).toContain("projects");
		});
	});

	it("leaves projects alone when something changes which they do not show", async () => {
		await withAdmin(async (tx) => {
			const institution = await seedPublishedInstitution(tx, { isPartner: true });

			const tags = await publishWith(tx, institution, { summary: "New summary" });

			expect(tags).toContain("members-partners");
			expect(tags).not.toContain("projects");
		});
	});

	it("leaves projects alone when an institution without projects is renamed", async () => {
		await withAdmin(async (tx) => {
			const institution = await seedPublishedInstitution(tx, { isPartner: false });

			const tags = await publishWith(tx, institution, { name: "New name" });

			expect(tags).toContain("members-partners");
			expect(tags).not.toContain("projects");
		});
	});

	it("refreshes projects when a partner is merged into another institution", async () => {
		await withAdmin(async (tx) => {
			const source = await seedPublishedInstitution(tx, { isPartner: true });
			const target = await seedPublishedInstitution(tx, { isPartner: false });

			expect(await runAction(() => mergeEntitiesAction(source, target))).toContain("projects");
		});
	});

	it.each([
		{ isPartner: true, title: "refreshes projects when a partner is deleted" },
		{
			isPartner: false,
			title: "leaves projects alone when an institution without projects is deleted",
		},
	])("$title", async ({ isPartner }) => {
		await withAdmin(async (tx) => {
			const institution = await seedPublishedInstitution(tx, { isPartner });

			const tags = await runAction(() => deleteInstitutionAction(institution));

			expect(tags.includes("projects")).toBe(isPartner);
		});
	});
});

describe("numbers and lists of members inside of texts", () => {
	/** An article whose text next to an image shows the current number of members. */
	async function seedArticleWithPlaceholder(tx: Transaction): Promise<void> {
		const type = await tx.query.entityTypes.findFirst({
			where: { type: "spotlight_articles" },
			columns: { id: true },
		});
		assert(type);
		const { versionId } = await createPublishedDocument(tx, type.id, `article-${randomUUID()}`);
		const fieldName = await tx.query.entityTypesFieldsNames.findFirst({
			where: { entityTypeId: type.id },
			columns: { id: true },
		});
		assert(fieldName);
		const [field] = await tx
			.insert(schema.fields)
			.values({ entityVersionId: versionId, fieldNameId: fieldName.id })
			.returning({ id: schema.fields.id });
		assert(field);
		const blockType = await tx.query.contentBlockTypes.findFirst({
			where: { type: "media_text" },
			columns: { id: true },
		});
		assert(blockType);
		const [block] = await tx
			.insert(schema.contentBlocks)
			.values({ fieldId: field.id, typeId: blockType.id, position: 0 })
			.returning({ id: schema.contentBlocks.id });
		const [asset] = await tx
			.insert(schema.assets)
			.values({ key: `test/${randomUUID()}`, label: "Test", mimeType: "image/png" })
			.returning({ id: schema.assets.id });
		assert(block);
		assert(asset);
		await tx.insert(schema.mediaTextContentBlocks).values({
			id: block.id,
			imageId: asset.id,
			content: {
				type: "doc",
				content: [
					{
						type: "paragraph",
						content: [{ type: "placeholderValue", attrs: { kind: "member-countries-count" } }],
					},
				],
			},
		});
	}

	it("refreshes pages which show them in a text next to an image", async () => {
		await withAdmin(async (tx) => {
			await dispatchWebhook({ tags: ["members-partners"] });
			expect(getRefreshedTags()).not.toContain("spotlight-articles");

			await seedArticleWithPlaceholder(tx);
			await dispatchWebhook({ tags: ["members-partners"] });
			expect(getRefreshedTags()).toContain("spotlight-articles");
		});
	});
});
