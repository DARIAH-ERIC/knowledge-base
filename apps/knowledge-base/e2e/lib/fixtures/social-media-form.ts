import { type Locator, type Page, expect } from "@playwright/test";

/** `form` narrows the search to one form, e.g. in a sheet on top of a page with a form of its own. */
export async function createSocialMediaInForm(
	page: Page,
	name: string,
	url: string,
	form: Locator | Page = page,
): Promise<void> {
	const createButton = form.getByRole("button", { name: "Create social media" });
	await expect(createButton).toBeVisible();
	await createButton.click();
	const dialog = page.getByRole("dialog", { name: "Create social media" });
	await dialog.getByLabel("Name", { exact: true }).fill(name);
	await dialog.getByLabel("URL").fill(url);
	const typeControl = dialog
		.locator('[data-slot="control"]')
		.filter({ has: page.locator('[data-slot="label"]', { hasText: "Type" }) });
	await typeControl.locator("button[aria-expanded]:not([slot])").click();
	await page.getByRole("option").first().click();
	await dialog.getByRole("button", { name: "Create" }).click();
	await dialog.waitFor({ state: "hidden" });
	await expect(form.getByText(name, { exact: true })).toBeVisible();
}

/** The buttons which a non-admin form shows for an account its user may change. */
export function socialMediaEditButton(form: Locator | Page, name: string): Locator {
	return form.getByRole("button", { name: `Edit ${name}`, exact: true });
}

export function socialMediaDeleteButton(form: Locator | Page, name: string): Locator {
	return form.getByRole("button", { name: `Delete ${name}`, exact: true });
}

/** Changes a linked account in the dialog of a non-admin form, which saves it right away. */
export async function editSocialMediaInForm(
	page: Page,
	current: Readonly<{ name: string; url: string }>,
	next: Readonly<{ name: string; url: string }>,
	form: Locator | Page = page,
): Promise<void> {
	await socialMediaEditButton(form, current.name).click();
	const dialog = page.getByRole("dialog", { name: "Edit social media" });
	await expect(dialog.getByLabel("URL")).toHaveValue(current.url);
	await dialog.getByLabel("Name", { exact: true }).fill(next.name);
	await dialog.getByLabel("URL").fill(next.url);
	await dialog.getByRole("button", { name: "Save", exact: true }).click();
	await dialog.waitFor({ state: "hidden" });
	await expect(form.getByText(next.name, { exact: true })).toBeVisible();
}

/** Deletes a linked account, not only its link, in the dialog of a non-admin form. */
export async function deleteSocialMediaInForm(
	page: Page,
	name: string,
	form: Locator | Page = page,
): Promise<void> {
	await socialMediaDeleteButton(form, name).click();
	const dialog = page.getByRole("dialog", { name: "Delete social media" });
	await dialog.getByRole("button", { name: "Delete", exact: true }).click();
	await dialog.waitFor({ state: "hidden" });
	await expect(form.getByText(name, { exact: true })).toBeHidden();
}

/** The note the social media picker shows while its links differ from the saved ones. */
export function socialMediaUnsavedNote(page: Page): Locator {
	return page.getByRole("status").filter({ hasText: /only linked once you save|Save to keep/ });
}
