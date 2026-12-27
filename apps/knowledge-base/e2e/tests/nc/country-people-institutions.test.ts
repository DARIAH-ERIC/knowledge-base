import { randomUUID } from "node:crypto";

import type { Locator, Page } from "@playwright/test";

import { waitForActionSuccess } from "@/e2e/lib/fixtures/action-success";
import { openActionsMenu } from "@/e2e/lib/fixtures/actions-menu";
import { selectTab } from "@/e2e/lib/fixtures/hydration";
import {
	createSocialMediaInForm,
	deleteSocialMediaInForm,
	editSocialMediaInForm,
	socialMediaEditButton,
} from "@/e2e/lib/fixtures/social-media-form";
import { expect, test } from "@/e2e/lib/test";

/**
 * Delegated people + institution management on the non-admin country dashboard
 * (`/dashboard/countries/<code>/edit`). The `nc` persona is seeded as `national_coordinator` of the
 * first published country (see `seedReportingPersonas`), which `db.getCountryOption()` resolves.
 *
 * People and partner institutions attach to the **country document** (matching the admin model),
 * while the Details tab edits the national consortium. Both are saved as drafts where versioned;
 * publishing stays admin-only.
 *
 * SEEDING PREREQUISITE: the country must have a national consortium (`is_national_consortium_of`)
 * and DARIAH ERIC must exist — otherwise the edit page `notFound()`s / hides the Institutions tab.
 * The `beforeAll` asserts the page is reachable so an unmet prerequisite fails loudly.
 *
 * NOTE: control selectors mirror the admin working-groups / reverse-relation page objects; validate
 * on first run if the UI primitives change.
 */
test.describe("country people and institutions (delegated national coordinator)", () => {
	test.describe.configure({ mode: "default" });

	let code: string;
	let countryDocumentId: string;
	let countryVersionId: string;

	test.beforeAll(async ({ db }) => {
		const country = await db.getCountryOption();
		code = country.slug;
		countryDocumentId = country.id;
		const versionId = await db.getPublishedVersionId(country.id);
		expect(versionId, "the coordinator's country must be published").not.toBeNull();
		countryVersionId = versionId!;
	});

	test.afterAll(async ({ db }, testInfo) => {
		await db.cleanupWorkerPersons(testInfo.workerIndex);
		await db.cleanupWorkerInstitutions(testInfo.workerIndex);
		await db.cleanupWorkerSocialMedia(testInfo.workerIndex);
	});

	async function gotoEdit(page: Page): Promise<void> {
		await page.goto(`/en/dashboard/countries/${code}/edit`);
		// Fails loudly if the consortium/ERIC prerequisite is unmet (the page would 404 instead).
		await expect(page.getByRole("tab", { name: "People" })).toBeVisible();
	}

	/**
	 * The row containing `text`, paging forward through the (client-side paginated) table until it
	 * shows: the seeded country may have more relations than fit on one page.
	 */
	async function findRow(page: Page, table: Locator, text: string): Promise<Locator> {
		const row = table.getByRole("row").filter({ hasText: text });
		const next = page.getByRole("link", { name: "Next page" });
		await expect(async () => {
			if (!(await row.isVisible()) && (await next.isVisible())) {
				await next.click();
			}
			await expect(row).toBeVisible({ timeout: 1_000 });
		}).toPass({ timeout: 20_000 });
		return row;
	}

	test("person tab: creates, links and edits a draft person without reloading", async ({
		page,
		db,
	}, testInfo) => {
		const prefix = `[e2e-worker-${String(testInfo.workerIndex)}]`;
		const name = `${prefix} Country Person ${randomUUID()}`;
		const sortName = `${prefix}, Country Person`;
		const email = `${randomUUID()}@example.com`;

		await gotoEdit(page);
		await selectTab(page.getByRole("tab", { name: "People" }));

		await page.getByRole("button", { name: "Create new person" }).click();
		const dialog = page.getByRole("dialog", { name: "Create new person" });
		await dialog.getByLabel("Name", { exact: true }).fill(name);
		await dialog.getByRole("textbox", { name: "Sort name" }).fill(sortName);
		await dialog.getByRole("textbox", { name: "Email", exact: true }).fill(email);
		await dialog.getByRole("button", { name: "Create person" }).click();
		await dialog.waitFor({ state: "hidden" });

		// Select the first allowed country role (avoids hard-coding the exact role set).
		const roleControl = page
			.locator('[data-slot="control"]')
			.filter({ has: page.getByText("Role", { exact: true }) });
		await roleControl.locator("button").click();
		await page.getByRole("option").first().click();

		const form = page
			.locator("form")
			.filter({ has: page.getByRole("button", { name: "Add person" }) });
		// The relation description is admin-only.
		await expect(form.getByRole("textbox", { name: "Description", exact: true })).toHaveCount(0);
		const startDate = form.getByRole("group", { name: "Start date" });
		await startDate.getByRole("spinbutton", { name: /day/i }).click();
		await page.keyboard.type("01");
		await startDate.getByRole("spinbutton", { name: /month/i }).click();
		await page.keyboard.type("01");
		await startDate.getByRole("spinbutton", { name: /year/i }).click();
		await page.keyboard.type("2020");

		await waitForActionSuccess({
			page,
			trigger: async () => {
				await page.getByRole("button", { name: "Add person" }).click();
			},
		});

		const person = await db.getPersonByName(name);
		expect(person, "the created person exists").not.toBeNull();
		expect(await db.getPublishedVersionId(person!.documentId)).toBeNull();

		// The relation targets the COUNTRY document, not the consortium.
		const relations = await db.getPersonRelationsByUnitVersionId(countryVersionId);
		expect(relations.some((relation) => relation.personId === person!.documentId)).toBe(true);

		// Editing only the name keeps what was set on creation: the edit sheet loads the full person,
		// and saving it rewrites every field.
		const editedName = `${name} (edited)`;
		const peopleTable = page.getByRole("grid", { name: "people" });
		await openActionsMenu(await findRow(page, peopleTable, name));
		await page.getByRole("menuitem", { name: "Edit person", exact: true }).click();

		const editSheet = page.getByRole("dialog", { name: "Edit person" });
		const nameField = editSheet.getByLabel("Name", { exact: true });
		await expect(nameField).toHaveValue(name);
		await expect(editSheet.getByRole("textbox", { name: "Email", exact: true })).toHaveValue(email);
		await nameField.fill(editedName);
		await waitForActionSuccess({
			page,
			trigger: async () => {
				await editSheet.getByRole("button", { name: "Save", exact: true }).click();
			},
		});

		const edited = await db.getPersonByName(editedName);
		expect(edited, "the edited person exists").not.toBeNull();
		expect(edited!.email).toBe(email);
		expect(await db.getPublishedVersionId(edited!.documentId)).toBeNull();
	});

	test("person tab: lists a freshly created draft person in the picker after reload", async ({
		page,
		db,
	}, testInfo) => {
		const prefix = `[e2e-worker-${String(testInfo.workerIndex)}]`;
		const name = `${prefix} Reload Person ${randomUUID()}`;
		// A `0000`-prefixed sort name collates first under the db's en_US.utf8 collation, so the new
		// draft lands on the first page of the picker's options — which is capped and ordered by sort
		// name — regardless of how many other persons are seeded.
		const sortName = `0000 ${prefix} Reload Person`;

		await gotoEdit(page);
		await selectTab(page.getByRole("tab", { name: "People" }));

		await page.getByRole("button", { name: "Create new person" }).click();
		const dialog = page.getByRole("dialog", { name: "Create new person" });
		await dialog.getByLabel("Name", { exact: true }).fill(name);
		await dialog.getByRole("textbox", { name: "Sort name" }).fill(sortName);
		await dialog.getByRole("button", { name: "Create person" }).click();
		await dialog.waitFor({ state: "hidden" });

		const person = await db.getPersonByName(name);
		expect(person, "the created draft person exists").not.toBeNull();
		expect(await db.getPublishedVersionId(person!.documentId)).toBeNull();

		// Reload to discard the client-side selection and exercise the SERVER-rendered initial options.
		// Regression: the page server-fetched published persons only, so after a refresh the picker
		// dropped the just-created draft even though the (draft-aware) options api would still find it.
		await gotoEdit(page);
		await selectTab(page.getByRole("tab", { name: "People" }));

		// Open the picker WITHOUT typing: searching would hit the draft-aware api and mask the bug,
		// which only affects the initial, server-provided option list.
		const personControl = page
			.locator('[data-slot="control"]')
			.filter({ has: page.getByText("Person", { exact: true }) });
		await personControl.getByRole("button").first().click();

		const listbox = page.getByRole("listbox", { name: "Person" });
		await expect(listbox.getByRole("option", { name, exact: true })).toBeVisible();
	});

	test("institution tab: creates, links and edits a draft institution without reloading", async ({
		page,
		db,
	}, testInfo) => {
		const prefix = `[e2e-worker-${String(testInfo.workerIndex)}]`;
		const name = `${prefix} Partner Institution ${randomUUID()}`;
		const acronym = `E2E-${randomUUID().slice(0, 8)}`;

		await gotoEdit(page);
		await selectTab(page.getByRole("tab", { name: "Institutions" }));

		// Create a new (draft) institution; the create action also adds the `is_located_in` edge and
		// selects it in the picker.
		await page.getByRole("button", { name: "Create new institution" }).click();
		const dialog = page.getByRole("dialog", { name: "Create new institution" });
		await dialog.getByLabel("Name", { exact: true }).fill(name);
		await dialog.getByRole("textbox", { name: "Acronym", exact: true }).fill(acronym);
		await dialog.getByRole("button", { name: "Create institution" }).click();
		await dialog.waitFor({ state: "hidden" });

		// Choose the first partner status, fill the start date, and create the partner relation. The
		// status select renders because the ERIC↔institution reverse relation offers several statuses
		// (member / cooperating partner / partner institution / …).
		const statusControl = page
			.locator('[data-slot="control"]')
			.filter({ has: page.getByText("Relation type", { exact: true }) });
		await statusControl.locator("button").click();
		await page.getByRole("option").first().click();

		const form = page
			.locator("form")
			.filter({ has: page.getByRole("button", { name: "Add institution" }) });
		const startDate = form.getByRole("group", { name: "Start date" });
		await startDate.getByRole("spinbutton", { name: /day/i }).click();
		await page.keyboard.type("01");
		await startDate.getByRole("spinbutton", { name: /month/i }).click();
		await page.keyboard.type("01");
		await startDate.getByRole("spinbutton", { name: /year/i }).click();
		await page.keyboard.type("2020");

		await waitForActionSuccess({
			page,
			trigger: async () => {
				await page.getByRole("button", { name: "Add institution" }).click();
			},
		});

		const institution = await db.getInstitutionByName(name);
		expect(institution, "the created institution exists").not.toBeNull();
		// Delegated create never publishes.
		expect(await db.getPublishedVersionId(institution!.documentId)).toBeNull();

		const relations = await db.getUnitRelationsBySourceDocumentId(institution!.documentId);
		// Located in the coordinator's country (added by the create action).
		expect(
			relations.some(
				(relation) =>
					relation.statusType === "is_located_in" &&
					relation.relatedUnitDocumentId === countryDocumentId,
			),
		).toBe(true);
		// A partner edge to DARIAH ERIC (some non-`is_located_in` relation to another unit).
		expect(
			relations.some(
				(relation) =>
					relation.statusType !== "is_located_in" &&
					relation.relatedUnitDocumentId !== countryDocumentId,
			),
		).toBe(true);

		// Editing only the name keeps what was set on creation: the edit sheet loads the full
		// institution, and saving it rewrites every field.
		const editedName = `${name} (edited)`;
		const institutionsTable = page.getByRole("grid", { name: "Institutions" });
		await openActionsMenu(await findRow(page, institutionsTable, name));
		await page.getByRole("menuitem", { name: "Edit institution", exact: true }).click();

		const editSheet = page.getByRole("dialog", { name: "Edit institution" });
		const nameField = editSheet.getByLabel("Name", { exact: true });
		await expect(nameField).toHaveValue(name);
		await expect(editSheet.getByRole("textbox", { name: "Acronym", exact: true })).toHaveValue(
			acronym,
		);
		await nameField.fill(editedName);
		await waitForActionSuccess({
			page,
			trigger: async () => {
				await editSheet.getByRole("button", { name: "Save", exact: true }).click();
			},
		});

		const edited = await db.getInstitutionByName(editedName);
		expect(edited, "the edited institution exists").not.toBeNull();
		expect(edited!.acronym).toBe(acronym);
		expect(await db.getPublishedVersionId(edited!.documentId)).toBeNull();
	});

	test("institution tab: lists a freshly created draft institution in the picker after reload", async ({
		page,
		db,
	}, testInfo) => {
		const prefix = `[e2e-worker-${String(testInfo.workerIndex)}]`;
		const name = `${prefix} Reload Institution ${randomUUID()}`;

		await gotoEdit(page);
		await selectTab(page.getByRole("tab", { name: "Institutions" }));

		// Creating the draft institution also adds its `is_located_in` edge to the country, so it is in
		// scope for the country-scoped picker even without completing a partner relation.
		await page.getByRole("button", { name: "Create new institution" }).click();
		const dialog = page.getByRole("dialog", { name: "Create new institution" });
		await dialog.getByLabel("Name", { exact: true }).fill(name);
		await dialog.getByRole("button", { name: "Create institution" }).click();
		await dialog.waitFor({ state: "hidden" });

		const institution = await db.getInstitutionByName(name);
		expect(institution, "the created draft institution exists").not.toBeNull();
		expect(await db.getPublishedVersionId(institution!.documentId)).toBeNull();

		// Reload to drop the client-side selection. Unlike the person picker, this one always fetches
		// from the options api, so the regression here is the api filtering to published-only — a draft
		// institution the coordinator just created would vanish from the picker after a refresh.
		await gotoEdit(page);
		await selectTab(page.getByRole("tab", { name: "Institutions" }));

		const institutionControl = page
			.locator('[data-slot="control"]')
			.filter({ has: page.getByText("Institution", { exact: true }) });
		await institutionControl.getByRole("button").first().click();

		// Search by the unique name so the assertion is independent of how many institutions are located
		// in the country; the query still hits the draft-aware, country-scoped options api. The picker's
		// search input is autofocused when the popover opens, so typing lands there.
		const listbox = page.getByRole("listbox", { name: "Institution" });
		await listbox.waitFor();
		await page.keyboard.type(name);
		await expect(listbox.getByRole("option", { name, exact: true })).toBeVisible();
	});

	test("institution tab: creates, edits and deletes social media of an institution", async ({
		page,
		db,
	}, testInfo) => {
		const prefix = `[e2e-worker-${String(testInfo.workerIndex)}]`;
		const institutionName = `${prefix} Social Institution ${randomUUID()}`;
		const name = `${prefix} Institution Social ${randomUUID()}`;
		const editedName = `${name} edited`;

		const ericDocumentId = await db.getEntityDocumentIdBySlug("dariah-eu");
		expect(ericDocumentId, "DARIAH ERIC must exist").not.toBeNull();
		const institution = await db.createPublishedInstitution({
			name: institutionName,
			slug: `e2e-${randomUUID()}`,
		});
		const start = new Date("2020-01-01T00:00:00.000Z");
		await db.addUnitRelation({
			unitDocumentId: institution.documentId,
			relatedUnitDocumentId: countryDocumentId,
			statusType: "is_located_in",
			start,
		});
		await db.addUnitRelation({
			unitDocumentId: institution.documentId,
			relatedUnitDocumentId: ericDocumentId!,
			statusType: "is_partner_institution_of",
			start,
		});

		await gotoEdit(page);
		await selectTab(page.getByRole("tab", { name: "Institutions" }));
		const table = page.getByRole("grid", { name: "Institutions" });
		const sheet = page.getByRole("dialog", { name: "Edit institution" });

		/** The sheet loads the institution when it opens, and with it which accounts may be changed. */
		async function openSheet(): Promise<void> {
			await openActionsMenu(await findRow(page, table, institutionName));
			await page.getByRole("menuitem", { name: "Edit institution", exact: true }).click();
			await expect(sheet.getByLabel("Name", { exact: true })).toHaveValue(institutionName);
		}

		await openSheet();
		await createSocialMediaInForm(page, name, "https://example.com/before", sheet);
		// The account belongs to the institution once the form has linked it.
		await expect(socialMediaEditButton(sheet, name)).toBeHidden();
		await waitForActionSuccess({
			page,
			trigger: () => sheet.getByRole("button", { name: "Save", exact: true }).click(),
		});
		await sheet.waitFor({ state: "hidden" });

		await openSheet();
		await editSocialMediaInForm(
			page,
			{ name, url: "https://example.com/before" },
			{ name: editedName, url: "https://example.com/after" },
			sheet,
		);
		expect(await db.getSocialMediaByName(editedName)).toMatchObject({
			url: "https://example.com/after",
		});

		await deleteSocialMediaInForm(page, editedName, sheet);
		expect(await db.getSocialMediaByName(editedName)).toBeNull();
	});
});
