import { assert } from "@acdh-oeaw/lib";
import { faker as f } from "@faker-js/faker";
import slugify from "@sindresorhus/slugify";
import { describe, expect, it } from "vitest";

import type { ContentBlockInput } from "@/lib/content-block-input";
import { createDraftDocument } from "@/lib/data/entity-lifecycle";
import { replaceEntityVersionFieldContentBlocks } from "@/lib/data/entity-version-fields";
import type { Transaction } from "@/lib/db";
import { withTransaction } from "@/test/lib/with-transaction";

async function seedVersion(tx: Transaction): Promise<string> {
	const entityType = await tx.query.entityTypes.findFirst({
		where: { type: "news" },
		columns: { id: true },
	});
	assert(entityType);

	const { versionId } = await createDraftDocument(tx, entityType.id, slugify(f.lorem.sentence()));

	return versionId;
}

function createEmbed(content: { url?: string; title?: string }): ContentBlockInput {
	return { id: "embed", type: "embed", content };
}

describe("saving an embed block", () => {
	it.each([
		["no url and title", {}],
		["no url", { title: "A video" }],
		["a blank url", { url: " ", title: "A video" }],
		["no title", { url: "https://example.org/video" }],
	])("refuses an embed with %s", async (_name, content) => {
		await withTransaction(async (tx) => {
			const versionId = await seedVersion(tx);

			await expect(
				replaceEntityVersionFieldContentBlocks(tx, versionId, "content", [createEmbed(content)]),
			).rejects.toMatchObject({ kind: "embed-block-incomplete" });
		});
	});

	it("accepts a complete embed", async () => {
		await withTransaction(async (tx) => {
			const versionId = await seedVersion(tx);

			await expect(
				replaceEntityVersionFieldContentBlocks(tx, versionId, "content", [
					createEmbed({ url: "https://example.org/video", title: "A video" }),
				]),
			).resolves.toBeUndefined();
		});
	});
});
