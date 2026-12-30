import { randomUUID } from "node:crypto";

import { waitForHydration } from "@/e2e/lib/fixtures/hydration";
import { expect, test } from "@/e2e/lib/test";

/** The button which opens the quick search is only in the page's header on small screens. */
test.use({ viewport: { width: 393, height: 852 } });

test.describe("quick search", () => {
	test.afterAll(async ({ db }, testInfo) => {
		await db.cleanupWorkerProjects(testInfo.workerIndex);
	});

	test("shows what the server found, whatever the order of the terms", async ({ db, page }) => {
		const id = randomUUID();
		const name = `[e2e-worker-${String(test.info().workerIndex)}] Łódź Archive ${id}`;
		await db.createProject({ name, slug: `e2e-${id}`, status: "draft" });

		await page.goto("/en/dashboard/administrator");
		const button = page.getByRole("button", { name: "Open quick search" });
		await waitForHydration(button);
		await button.click();

		const dialog = page.getByRole("dialog", { name: "Quick search" });
		const input = dialog.getByRole("searchbox");
		const result = dialog.getByRole("menuitem", { name });

		await input.fill(`${id} archive`);
		await expect(result).toBeVisible();

		await input.fill(`lodz ${id}`);
		await expect(result).toBeVisible();

		// The pages of the dashboard are still filtered by what was typed.
		await expect(dialog.getByRole("menuitem")).toHaveCount(1);
		await input.fill("Persons");
		await expect(dialog.getByRole("menuitem", { name: "Persons", exact: true })).toBeVisible();
	});
});
