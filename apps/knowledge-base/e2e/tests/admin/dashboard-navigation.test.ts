import { waitForHydration } from "@/e2e/lib/fixtures/hydration";
import { expect, test } from "@/e2e/lib/test";

test.describe("dashboard navigation", () => {
	test("skips the menu with the skip link", async ({ page }) => {
		await page.goto("/en/dashboard/administrator/documentation-pages");
		await waitForHydration(page.getByRole("button", { name: "Toggle sidebar" }).first());

		await page.keyboard.press("Tab");
		await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
		await page.keyboard.press("Enter");

		/** The next stop is in the content, neither in the sidebar nor in the breadcrumbs. */
		const content = page.locator("#main-content");
		await expect(content).toBeFocused();
		await expect(content.getByRole("heading", { name: "Documentation pages" })).toBeVisible();
		await page.keyboard.press("Tab");
		await expect(content.locator(":focus")).toHaveCount(1);
	});

	/** For example after deleting the only entry on the last page. */
	test("shows the last page of the documentation pages when there are fewer", async ({ page }) => {
		await page.goto("/en/dashboard/administrator/documentation-pages?page=999");

		await expect(page.getByRole("heading", { name: "Documentation pages" })).toBeVisible();
		const url = new URL(page.url());
		expect(url.pathname).toBe("/en/dashboard/administrator/documentation-pages");
		expect(url.searchParams.get("page")).not.toBe("999");
	});
});
