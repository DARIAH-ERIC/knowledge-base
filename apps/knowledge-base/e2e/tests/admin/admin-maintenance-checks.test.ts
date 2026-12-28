import { clickHydrated } from "@/e2e/lib/fixtures/hydration";
import { expect, test } from "@/e2e/lib/test";

test.describe("admin – maintenance checks", () => {
	test("lists links in texts", async ({ page }) => {
		await page.goto("/en/dashboard/administrator/maintenance");
		await clickHydrated(page.getByRole("tab", { name: "Links in texts" }));

		const table = page.getByRole("grid", { name: "Links in texts" });
		await expect(table.getByRole("columnheader", { name: "Suggestion" })).toBeVisible();
	});
});
