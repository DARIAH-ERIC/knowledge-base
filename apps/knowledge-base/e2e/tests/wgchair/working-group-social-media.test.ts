import { randomUUID } from "node:crypto";

import { waitForActionSuccess } from "@/e2e/lib/fixtures/action-success";
import { waitForHydration } from "@/e2e/lib/fixtures/hydration";
import {
	createSocialMediaInForm,
	deleteSocialMediaInForm,
	editSocialMediaInForm,
	socialMediaEditButton,
} from "@/e2e/lib/fixtures/social-media-form";
import { expect, test } from "@/e2e/lib/test";

/**
 * Social media on the non-admin working group form. The `wgchair` persona chairs the group which
 * `db.getWorkingGroupOption()` resolves, see `working-group-people.test.ts`.
 */
test.describe("working group social media (delegated chair)", () => {
	test.afterAll(async ({ db }, testInfo) => {
		await db.cleanupWorkerSocialMedia(testInfo.workerIndex);
	});

	test("creates, edits and deletes an account", async ({ page, db }, testInfo) => {
		const name = `[e2e-worker-${String(testInfo.workerIndex)}] Chair Social ${randomUUID()}`;
		const editedName = `${name} edited`;
		const { slug } = await db.getWorkingGroupOption();

		await page.goto(`/en/dashboard/working-groups/${slug}/edit`);
		await waitForHydration(page.getByRole("button", { name: "Create social media" }));
		await createSocialMediaInForm(page, name, "https://example.com/before");

		// The account belongs to the group, and so to its chair, once the form has linked it.
		await expect(socialMediaEditButton(page, name)).toBeHidden();
		await waitForActionSuccess({
			page,
			trigger: () => page.getByRole("button", { name: /^Save working group/i }).click(),
		});

		await editSocialMediaInForm(
			page,
			{ name, url: "https://example.com/before" },
			{ name: editedName, url: "https://example.com/after" },
		);
		expect(await db.getSocialMediaByName(editedName)).toMatchObject({
			url: "https://example.com/after",
		});

		await deleteSocialMediaInForm(page, editedName);
		expect(await db.getSocialMediaByName(editedName)).toBeNull();
	});
});
