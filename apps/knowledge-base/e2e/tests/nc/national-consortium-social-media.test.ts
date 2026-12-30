import { randomUUID } from "node:crypto";

import { waitForActionSuccess } from "@/e2e/lib/fixtures/action-success";
import { waitForHydration } from "@/e2e/lib/fixtures/hydration";
import {
	createSocialMediaInForm,
	deleteSocialMediaInForm,
	editSocialMediaInForm,
	socialMediaDeleteButton,
	socialMediaEditButton,
} from "@/e2e/lib/fixtures/social-media-form";
import { expect, test } from "@/e2e/lib/test";

/**
 * Social media of the national consortium, on the Details tab of the non-admin country form. The
 * `nc` persona coordinates the country which `db.getCountryOption()` resolves, see
 * `country-people-institutions.test.ts`.
 */
test.describe("national consortium social media (delegated national coordinator)", () => {
	test.afterAll(async ({ db }, testInfo) => {
		await db.cleanupWorkerInstitutions(testInfo.workerIndex);
		await db.cleanupWorkerSocialMedia(testInfo.workerIndex);
	});

	test("creates, edits and deletes an account, unless another unit uses it too", async ({
		page,
		db,
	}, testInfo) => {
		const prefix = `[e2e-worker-${String(testInfo.workerIndex)}]`;
		const name = `${prefix} Consortium Social ${randomUUID()}`;
		const editedName = `${name} edited`;
		const { slug } = await db.getCountryOption();

		await page.goto(`/en/dashboard/countries/${slug}/edit`);
		await waitForHydration(page.getByRole("button", { name: "Create social media" }));
		await createSocialMediaInForm(page, name, "https://example.com/before");

		// The account belongs to the consortium, and so to its coordinator, once the form has linked it.
		await expect(socialMediaEditButton(page, name)).toBeHidden();
		await waitForActionSuccess({
			page,
			trigger: () => page.getByRole("button", { name: /^Save national consortium/i }).click(),
		});

		await editSocialMediaInForm(
			page,
			{ name, url: "https://example.com/before" },
			{ name: editedName, url: "https://example.com/after" },
		);
		const socialMedia = await db.getSocialMediaByName(editedName);
		expect(socialMedia).toMatchObject({ url: "https://example.com/after" });

		// An institution outside of the coordinator's country starts using the same account.
		const institution = await db.createPublishedInstitution({
			name: `${prefix} Sharing Institution ${randomUUID()}`,
			slug: `e2e-${randomUUID()}`,
		});
		await db.linkSocialMediaToUnit({
			socialMediaId: socialMedia!.id,
			unitVersionId: institution.versionId,
		});
		await page.reload();
		await expect(page.getByText(editedName, { exact: true })).toBeVisible();
		await expect(socialMediaEditButton(page, editedName)).toBeHidden();
		await expect(socialMediaDeleteButton(page, editedName)).toBeHidden();

		await db.deleteInstitution(institution.versionId);
		await page.reload();
		await waitForHydration(socialMediaDeleteButton(page, editedName));
		await deleteSocialMediaInForm(page, editedName);
		expect(await db.getSocialMediaByName(editedName)).toBeNull();
	});
});
