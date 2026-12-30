import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { faker as f } from "@faker-js/faker";
import slugify from "@sindresorhus/slugify";
import { v7 as uuidv7 } from "uuid";
import { describe, expect, it } from "vitest";

import type { Database } from "@/middlewares/db";
import { createTestClient } from "~/test/lib/create-test-client";
import { withTransaction } from "~/test/lib/with-transaction";

/** A published news item with an empty `content` field. */
async function seedNewsItem(db: Database) {
	const [status, type, image] = await Promise.all([
		db.query.entityStatus.findFirst({ columns: { id: true }, where: { type: "published" } }),
		db.query.entityTypes.findFirst({ columns: { id: true }, where: { type: "news" } }),
		db.query.assets.findFirst({ columns: { id: true } }),
	]);

	assert(status, "No entity status in database.");
	assert(type, "No entity type in database.");
	assert(image, "No assets in database.");

	const fieldName = await db.query.entityTypesFieldsNames.findFirst({
		columns: { id: true },
		where: { entityTypeId: type.id, fieldName: "content" },
	});
	assert(fieldName, "No `content` field name for news in database.");

	const entityId = uuidv7();
	const versionId = uuidv7();
	const fieldId = uuidv7();
	const title = f.lorem.sentence();
	const slug = slugify(title);

	await db.insert(schema.entities).values({ id: entityId, slug, typeId: type.id });
	await db.insert(schema.entityVersions).values({ id: versionId, entityId, statusId: status.id });
	await db.insert(schema.news).values({
		id: versionId,
		title,
		summary: f.lorem.paragraph(),
		publicationDate: f.date.past(),
		imageId: image.id,
	});
	await db
		.insert(schema.fields)
		.values({ id: fieldId, entityVersionId: versionId, fieldNameId: fieldName.id });

	return { fieldId, slug };
}

/** Only the shared `content_blocks` row, without the row holding the block's own content. */
async function seedBlock(
	db: Database,
	fieldId: string,
	type: schema.ContentBlockTypes["type"],
	position: number,
	parentBlockId: string | null = null,
) {
	const blockType = await db.query.contentBlockTypes.findFirst({
		columns: { id: true },
		where: { type },
	});
	assert(blockType, `No \`${type}\` content block type in database.`);

	const id = uuidv7();
	await db
		.insert(schema.contentBlocks)
		.values({ id, fieldId, typeId: blockType.id, position, parentBlockId });

	return id;
}

async function seedRichTextBlock(db: Database, fieldId: string, position: number) {
	const id = await seedBlock(db, fieldId, "rich_text", position);
	const content = {
		type: "doc",
		content: [{ type: "paragraph", content: [{ type: "text", text: f.lorem.sentence() }] }],
	};
	await db.insert(schema.richTextContentBlocks).values({ id, content });
}

async function getContent(db: Database, slug: string) {
	const client = createTestClient(db);
	const response = await client.news.slugs[":slug"].$get({ param: { slug } });

	expect(response.status).toBe(200);

	const body = (await response.json()) as { content: Array<Record<string, unknown>> };

	return body.content;
}

describe("data content blocks", () => {
	async function seedDataBlock(
		db: Database,
		fieldId: string,
		values: { limit: number | null; selectedIds: Array<string> | null },
	) {
		const dataType = await db.query.dataContentBlockTypes.findFirst({
			columns: { id: true },
			where: { type: "events" },
		});
		assert(dataType, "No `events` data content block type in database.");

		const id = await seedBlock(db, fieldId, "data", 0);
		await db.insert(schema.dataContentBlocks).values({ id, typeId: dataType.id, ...values });
	}

	it("should return the explicitly selected entries in the order they were selected", async () => {
		await withTransaction(async (db) => {
			const { fieldId, slug } = await seedNewsItem(db);
			const selectedIds = [uuidv7(), uuidv7(), uuidv7()].toReversed();
			await seedDataBlock(db, fieldId, { limit: null, selectedIds });

			expect(await getContent(db, slug)).toEqual([
				{ type: "data", dataType: "events", limit: null, selectedIds },
			]);
		});
	});

	it("should return no selection for a block listing the most recent entries", async () => {
		await withTransaction(async (db) => {
			const { fieldId, slug } = await seedNewsItem(db);
			await seedDataBlock(db, fieldId, { limit: 5, selectedIds: null });

			expect(await getContent(db, slug)).toEqual([
				{ type: "data", dataType: "events", limit: 5, selectedIds: null },
			]);
		});
	});
});

describe("embed content blocks", () => {
	it("should leave out an embed which was never filled in", async () => {
		await withTransaction(async (db) => {
			const { fieldId, slug } = await seedNewsItem(db);
			await seedRichTextBlock(db, fieldId, 0);
			await seedBlock(db, fieldId, "embed", 1);
			await seedRichTextBlock(db, fieldId, 2);

			const content = await getContent(db, slug);

			expect(content.map((block) => block.type)).toEqual(["rich_text", "rich_text"]);
		});
	});

	it("should leave out an embed in a callout which was never filled in", async () => {
		await withTransaction(async (db) => {
			const { fieldId, slug } = await seedNewsItem(db);
			const calloutId = await seedBlock(db, fieldId, "callout", 0);
			await db.insert(schema.calloutContentBlocks).values({ id: calloutId, intent: "info" });
			await seedBlock(db, fieldId, "embed", 0, calloutId);

			expect(await getContent(db, slug)).toEqual([
				expect.objectContaining({ type: "callout", blocks: [] }),
			]);
		});
	});
});
