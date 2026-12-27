import { randomUUID } from "node:crypto";
import { join } from "node:path";

import type { Locator, Page } from "@playwright/test";

import { waitForActionSuccess } from "@/e2e/lib/fixtures/action-success";
import { AdminProjectsPage } from "@/e2e/lib/fixtures/admin-projects-page";
import type { DatabaseService } from "@/e2e/lib/fixtures/database-service";
import { createSocialMediaInForm } from "@/e2e/lib/fixtures/social-media-form";
import { expect, test } from "@/e2e/lib/test";

const ADMIN_STORAGE_STATE = join(import.meta.dirname, "../../.auth/admin.json");

/**
 * Partners of a project a national coordinator creates from the Projects step of a country report.
 *
 * Partners are project metadata, so they are chosen in the "Create new project" sheet together with
 * the project's other fields, and saved with the (draft) project. The report itself only records a
 * contribution to a project. Coordinators do not edit a project after creating it: drafts are
 * listed to every report, so one may have been created by someone else.
 *
 * Partner rows are document-level (`projects_to_organisational_units`), so publishing the draft
 * needs no copying. Covers what happens to them when the draft is approved (published: kept) and
 * when it is not (deleting is refused while a report refers to the project; once nothing does,
 * deleting removes the project with its partners, and leaves the partner organisation alone).
 */
test.describe("country report project partners (national coordinator)", () => {
	test.describe.configure({ mode: "default" });

	let campaignId: string | null = null;
	let reportId: string;
	let year: number;
	let slug: string;
	let prefix: string;
	let institution: { documentId: string; name: string };
	let otherInstitution: { documentId: string; name: string };
	let coordinatorRole: { id: string; role: string };

	test.beforeAll(async ({ db }) => {
		const workerIndex = test.info().workerIndex;
		prefix = `[e2e-worker-${String(workerIndex)}]`;
		year = 3800 + workerIndex;

		const campaign = await db.createOpenCampaign(year);
		campaignId = campaign.id;

		const country = await db.getCountryOption();
		slug = country.slug;
		const report = await db.createCountryReport({
			campaignId: campaign.id,
			countryDocumentId: country.id,
			status: "draft",
		});
		reportId = report.id;

		async function createInstitution(label: string): Promise<{ documentId: string; name: string }> {
			const name = `${prefix} ${label} ${randomUUID()}`;
			const created = await db.createPublishedInstitution({ name, slug: `e2e-${randomUUID()}` });
			return { documentId: created.documentId, name };
		}
		institution = await createInstitution("Partner Institution");
		otherInstitution = await createInstitution("Other Partner Institution");

		coordinatorRole = await db.getProjectRoleByType("coordinator");
	});

	test.afterAll(async ({ db }) => {
		// The campaign first: its project contributions reference the projects created here. Projects
		// before institutions: partner rows reference both.
		if (campaignId != null) {
			await db.deleteReportingCampaign(campaignId);
		}
		await db.cleanupWorkerProjects(test.info().workerIndex);
		await db.cleanupWorkerInstitutions(test.info().workerIndex);
		await db.cleanupWorkerSocialMedia(test.info().workerIndex);
	});

	async function gotoProjects(page: Page): Promise<void> {
		await page.goto(
			`/en/dashboard/reporting/country-reports/${String(year)}/${slug}/edit/projects`,
		);
	}

	/** Opens the "Create new project" sheet and fills the required project fields. */
	async function openCreateProjectSheet(page: Page, name: string): Promise<Locator> {
		await page.getByRole("button", { name: "Create new project" }).click();
		const dialog = page.getByRole("dialog", { name: "Create new project" });
		await dialog.getByLabel("Name", { exact: true }).fill(name);
		const scopeControl = dialog
			.locator('[data-slot="control"]')
			.filter({ has: page.getByText("Scope", { exact: true }) });
		await scopeControl.locator("button").click();
		await page.getByRole("option").first().click();
		const startDate = dialog.getByRole("group", { name: "Start date" });
		await startDate.getByRole("spinbutton", { name: /day/i }).click();
		await page.keyboard.type("01");
		await startDate.getByRole("spinbutton", { name: /month/i }).click();
		await page.keyboard.type("01");
		await startDate.getByRole("spinbutton", { name: /year/i }).click();
		await page.keyboard.type("2020");
		return dialog;
	}

	function partnersGroup(dialog: Locator): Locator {
		return dialog.getByRole("group", { name: "Project partners" });
	}

	/** Picks a partner organisation and role in the sheet's partner fields. */
	async function selectPartner(
		page: Page,
		dialog: Locator,
		unitName: string,
		roleLabel: string,
	): Promise<void> {
		const group = partnersGroup(dialog);

		const partnerControl = group
			.locator('[data-slot="control"]')
			.filter({ has: page.locator('[data-slot="label"]', { hasText: /^Partner$/ }) });
		await partnerControl.locator("button[aria-expanded]:not([slot])").click();
		await page.getByRole("searchbox").fill(unitName);
		await page.keyboard.press("Enter");
		const option = page.getByRole("option", { name: unitName, exact: true });
		await expect(option).toBeVisible();
		await option.click();
		await expect(option).toBeHidden();

		const roleControl = group
			.locator('[data-slot="control"]')
			.filter({ has: page.locator('[data-slot="label"]', { hasText: /^Partner role$/ }) });
		await roleControl.locator("button[aria-expanded]:not([slot])").click();
		const roleOption = page.getByRole("option", { name: roleLabel, exact: true });
		await roleOption.click();
		await expect(roleOption).toBeHidden();
	}

	async function addPartner(
		page: Page,
		dialog: Locator,
		unitName: string,
		roleLabel: string,
	): Promise<void> {
		await selectPartner(page, dialog, unitName, roleLabel);
		await partnersGroup(dialog).getByRole("button", { name: "Add partner" }).click();
		await expect(
			partnersGroup(dialog).getByRole("button", { name: `Remove partner ${unitName}` }),
		).toBeVisible();
	}

	/** A draft project with one partner, as if created from a report. */
	async function createDraftProjectWithPartner(
		db: DatabaseService,
	): Promise<{ documentId: string; name: string }> {
		const name = `${prefix} Draft project ${randomUUID()}`;
		const project = await db.createProject({ name, slug: `e2e-${randomUUID()}`, status: "draft" });
		await db.createProjectPartner({
			projectDocumentId: project.documentId,
			roleId: coordinatorRole.id,
			unitDocumentId: institution.documentId,
		});
		await db.createCountryReportProjectContribution({
			amountEuros: 1000,
			countryReportId: reportId,
			projectDocumentId: project.documentId,
		});
		return { documentId: project.documentId, name };
	}

	test("creates a draft project together with its partners", async ({ db, page }) => {
		const name = `${prefix} Project with partners ${randomUUID()}`;

		await gotoProjects(page);
		const dialog = await openCreateProjectSheet(page, name);
		const group = partnersGroup(dialog);
		await expect(group.getByText("No project partners.")).toBeVisible();

		await addPartner(page, dialog, institution.name, "Coordinator");
		await addPartner(page, dialog, otherInstitution.name, "Funder");

		// The same organisation in the same role cannot be added twice.
		await selectPartner(page, dialog, institution.name, "Coordinator");
		await expect(group.getByText("This partner already exists.")).toBeVisible();
		await expect(group.getByRole("button", { name: "Add partner" })).toBeDisabled();

		// A partner can be taken out again before the project is created.
		await group.getByRole("button", { name: `Remove partner ${otherInstitution.name}` }).click();
		await expect(
			group.getByRole("button", { name: `Remove partner ${otherInstitution.name}` }),
		).toHaveCount(0);

		await dialog.getByRole("button", { name: "Create project" }).click();
		await dialog.waitFor({ state: "hidden" });

		const project = await db.getProjectByName(name);
		expect(project, "the created project exists").not.toBeNull();
		expect(await db.getPublishedVersionId(project!.documentId)).toBeNull();
		expect(await db.getProjectPartnersByDocumentId(project!.documentId)).toStrictEqual([
			expect.objectContaining({
				roleId: coordinatorRole.id,
				unitDocumentId: institution.documentId,
			}),
		]);

		// The new project is selected for reporting; the report only records the contribution.
		await expect(page.getByRole("combobox", { name: "Project" })).toHaveValue(name);
		await page.getByLabel("Total funding amount").fill("2500");
		await waitForActionSuccess({
			page,
			trigger: async () => {
				await page.getByRole("button", { name: "Add", exact: true }).click();
			},
		});
		await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
		// Project metadata is not edited from the report.
		await expect(page.getByRole("button", { name: "Add partner" })).toHaveCount(0);
	});

	test("creates a draft project together with a new social media account", async ({ db, page }) => {
		const name = `${prefix} Project with social media ${randomUUID()}`;
		const socialMediaName = `${prefix} Project Social ${randomUUID()}`;

		await gotoProjects(page);
		const dialog = await openCreateProjectSheet(page, name);
		await createSocialMediaInForm(page, socialMediaName, "https://example.com/project", dialog);
		await dialog.getByRole("button", { name: "Create project" }).click();
		await dialog.waitFor({ state: "hidden" });

		const socialMedia = await db.getSocialMediaByName(socialMediaName);
		expect(socialMedia).toMatchObject({ url: "https://example.com/project" });
		expect(await db.getProjectRelationsByName(name)).toMatchObject({
			socialMediaIds: [socialMedia!.id],
		});
	});

	test("refuses a forged partner that is not a published organisation", async ({ db, page }) => {
		const name = `${prefix} Forged partner project ${randomUUID()}`;
		// Any document that is not an organisational unit, here a published project.
		const notAUnit = await db.createProject({
			name: `${prefix} Not an organisation ${randomUUID()}`,
			slug: `e2e-${randomUUID()}`,
			status: "published",
		});

		await gotoProjects(page);
		const dialog = await openCreateProjectSheet(page, name);
		await addPartner(page, dialog, institution.name, "Coordinator");

		await dialog
			.locator('input[name="partners.0.unitDocumentId"]')
			.evaluate((element, id) => ((element as HTMLInputElement).value = id), notAUnit.documentId);
		await dialog.getByRole("button", { name: "Create project" }).click();

		await expect(
			dialog.getByText("Project partners must be published organisations."),
		).toBeVisible();
		// Nothing is created: not the project, and so no partner either.
		expect(await db.getProjectByName(name)).toBeNull();
	});

	test("approved: publishing the draft keeps its partners", async ({ db, browser }, testInfo) => {
		const project = await createDraftProjectWithPartner(db);

		const adminContext = await browser.newContext({ storageState: ADMIN_STORAGE_STATE });
		try {
			const adminPage = await adminContext.newPage();
			const adminProjects = new AdminProjectsPage(adminPage, testInfo.workerIndex);
			await adminProjects.goto();
			await adminProjects.searchByName(project.name);
			await adminProjects.gotoDetailsFromList(project.name);
			// The reviewing administrator sees the partner on the draft.
			await expect(adminPage.getByText(institution.name)).toBeVisible();
			await adminProjects.publishItem();
		} finally {
			await adminContext.close();
		}

		expect(await db.getPublishedVersionId(project.documentId)).not.toBeNull();
		expect(await db.getProjectPartnersByDocumentId(project.documentId)).toStrictEqual([
			expect.objectContaining({
				roleId: coordinatorRole.id,
				unitDocumentId: institution.documentId,
			}),
		]);
		expect(
			await db.getCountryReportProjectContributionByProjectDocumentId(project.documentId),
		).not.toBeNull();
	});

	test("not approved: deleting the draft is refused while reported, then removes its partners", async ({
		db,
		page,
		browser,
	}, testInfo) => {
		const project = await createDraftProjectWithPartner(db);

		const adminContext = await browser.newContext({ storageState: ADMIN_STORAGE_STATE });
		try {
			const adminPage = await adminContext.newPage();
			const adminProjects = new AdminProjectsPage(adminPage, testInfo.workerIndex);

			// A never-published project is rejected by deleting it (it has no "Discard draft"). The
			// report records a contribution to it, so that is refused: reports are never changed as a
			// side effect.
			await adminProjects.goto();
			await adminProjects.searchByName(project.name);
			const refusedDialog = await adminProjects.openDeleteDialog(project.name);
			await adminProjects.confirmDelete(refusedDialog);
			await expect(
				refusedDialog.getByText(/A country or working group report refers to this record/),
			).toBeVisible();
			expect(await db.getProjectByName(project.name)).not.toBeNull();
			expect(await db.getProjectPartnersByDocumentId(project.documentId)).toHaveLength(1);

			// The coordinator takes the project out of the report.
			await gotoProjects(page);
			const item = page.getByRole("listitem").filter({ hasText: project.name });
			await waitForActionSuccess({
				page,
				trigger: async () => {
					await item.getByRole("button", { name: "Remove" }).click();
				},
			});
			await expect(item).toHaveCount(0);
			// The draft and its partners outlive the contribution, for the administrator to decide on.
			expect(await db.getProjectByName(project.name)).not.toBeNull();
			expect(await db.getProjectPartnersByDocumentId(project.documentId)).toHaveLength(1);

			// Now the administrator can delete it: the project goes, and its partners with it.
			await adminProjects.goto();
			await adminProjects.searchByName(project.name);
			const dialog = await adminProjects.openDeleteDialog(project.name);
			await adminProjects.confirmDelete(dialog);
			await expect(adminProjects.projectRowByName(project.name)).toHaveCount(0);
		} finally {
			await adminContext.close();
		}

		await expect.poll(async () => db.getProjectByName(project.name)).toBeNull();
		expect(await db.getProjectPartnersByDocumentId(project.documentId)).toHaveLength(0);
		// The partner organisation itself is untouched.
		expect(await db.getPublishedVersionId(institution.documentId)).not.toBeNull();
	});
});
