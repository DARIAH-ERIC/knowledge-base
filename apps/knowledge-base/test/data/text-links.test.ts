import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import {
	collectTextLinks,
	findTextLinksWithoutScheme,
} from "@dariah-eric/database/text-links-service";
import { faker as f } from "@faker-js/faker";
import slugify from "@sindresorhus/slugify";
import type { JSONContent } from "@tiptap/core";
import * as v from "valibot";
import { describe, expect, it } from "vitest";

import { ContentBlockInputSchema } from "@/lib/content-block-input";
import { createDraftDocument } from "@/lib/data/entity-lifecycle";
import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { withTransaction } from "@/test/lib/with-transaction";

function link(href: string | null, text = "Website", ...marks: Array<string>): JSONContent {
	return {
		type: "text",
		text,
		marks: [
			{ type: "link", attrs: { href } },
			...marks.map((type) => {
				return { type };
			}),
		],
	};
}

function doc(...content: Array<JSONContent>): JSONContent {
	return { type: "doc", content: [{ type: "paragraph", content }] };
}

async function getAsset(tx: Transaction) {
	const asset = await tx.query.assets.findFirst({ columns: { id: true } });
	assert(asset, "No asset found in database — seed one first.");
	return asset;
}

/** A draft news item with one field, and a link in the caption of its image. */
async function seedNews(tx: Transaction): Promise<{ fieldId: string; slug: string }> {
	const entityType = await tx.query.entityTypes.findFirst({
		where: { type: "news" },
		columns: { id: true },
	});
	assert(entityType, "news entity type not found in database");

	const title = f.lorem.sentence();
	const slug = slugify(title);
	const { versionId } = await createDraftDocument(tx, entityType.id, slug);
	const asset = await getAsset(tx);

	await tx.insert(schema.news).values({
		id: versionId,
		title,
		summary: f.lorem.paragraph(),
		publicationDate: new Date("2025-01-15T00:00:00.000Z"),
		imageId: asset.id,
		imageCaption: doc(link("main-image.example.com")),
	});

	const fieldName = await tx.query.entityTypesFieldsNames.findFirst({
		where: { entityTypeId: entityType.id, fieldName: "content" },
		columns: { id: true },
	});
	assert(fieldName);

	const [field] = await tx
		.insert(schema.fields)
		.values({ entityVersionId: versionId, fieldNameId: fieldName.id })
		.returning({ id: schema.fields.id });
	assert(field);

	return { fieldId: field.id, slug };
}

async function addBlock(
	tx: Transaction,
	fieldId: string,
	type: schema.ContentBlockTypes["type"],
	position: number,
	parentBlockId: string | null = null,
): Promise<string> {
	const blockType = await tx.query.contentBlockTypes.findFirst({
		where: { type },
		columns: { id: true },
	});
	assert(blockType, `${type} content block type not found in database`);

	const [block] = await tx
		.insert(schema.contentBlocks)
		.values({ fieldId, typeId: blockType.id, position, parentBlockId })
		.returning({ id: schema.contentBlocks.id });
	assert(block);

	return block.id;
}

describe("collectTextLinks", () => {
	it("reads a link with formatting as one", () => {
		const content = doc(
			link("example.com", "The "),
			link("example.com", "DARIAH", "bold"),
			link("example.com", " website"),
			{ type: "text", text: " and " },
			link("example.com", "again"),
			link("example.org", "another"),
		);

		expect(collectTextLinks(content)).toEqual([
			{ href: "example.com", text: "The DARIAH website" },
			{ href: "example.com", text: "again" },
			{ href: "example.org", text: "another" },
		]);
	});

	it("finds buttons, and links in documents nested in attributes", () => {
		const content = {
			type: "doc",
			content: [
				{ type: "table", attrs: { caption: doc(link("table.example.com")) }, content: [] },
				{
					type: "paragraph",
					content: [
						{ type: "footnote", attrs: { content: doc(link("footnote.example.com")) } },
						{ type: "buttonLink", attrs: { href: "button.example.com", label: "Apply" } },
					],
				},
			],
		};

		expect(collectTextLinks(content)).toEqual([
			{ href: "table.example.com", text: "Website" },
			{ href: "footnote.example.com", text: "Website" },
			{ href: "button.example.com", text: "Apply" },
		]);
	});

	it("ignores links to a document or an entity, which have no address", () => {
		expect(collectTextLinks(doc(link(null)))).toEqual([]);
	});
});

describe("ContentBlockInputSchema", () => {
	it("completes the address of a hero button", () => {
		const input = {
			id: "hero",
			type: "hero",
			content: {
				ctas: [
					{ label: "Apply", url: "www.example.com" },
					{ label: "About", url: "/about" },
				],
			},
		};

		expect(v.parse(ContentBlockInputSchema, input)).toMatchObject({
			content: {
				ctas: [
					{ label: "Apply", url: "https://www.example.com" },
					{ label: "About", url: "/about" },
				],
			},
		});
	});
});

describe("findTextLinksWithoutScheme", () => {
	it("finds links in all texts and captions of an entity", async () => {
		await withTransaction(async (tx) => {
			const { fieldId, slug } = await seedNews(tx);
			const { id: imageId } = await getAsset(tx);

			const textId = await addBlock(tx, fieldId, "rich_text", 0);
			await tx
				.insert(schema.richTextContentBlocks)
				.values({ id: textId, content: doc(link("text.example.com/a")) });

			const calloutId = await addBlock(tx, fieldId, "callout", 1);
			await tx.insert(schema.calloutContentBlocks).values({ id: calloutId, intent: "info" });
			const calloutTextId = await addBlock(tx, fieldId, "rich_text", 0, calloutId);
			await tx
				.insert(schema.richTextContentBlocks)
				.values({ id: calloutTextId, content: doc(link("someone@example.com")) });

			const captionedImageId = await addBlock(tx, fieldId, "image", 2);
			await tx
				.insert(schema.imageContentBlocks)
				.values({ id: captionedImageId, imageId, caption: doc(link("image.example.com")) });

			const embedId = await addBlock(tx, fieldId, "embed", 3);
			await tx.insert(schema.embedContentBlocks).values({
				id: embedId,
				url: "https://example.com/video",
				title: "A video",
				caption: doc(link("embed.example.com")),
			});

			const mediaTextId = await addBlock(tx, fieldId, "media_text", 4);
			await tx.insert(schema.mediaTextContentBlocks).values({
				id: mediaTextId,
				imageId,
				content: doc(link("media-text.example.com")),
				caption: doc(link("media-text-caption.example.com")),
			});

			const galleryId = await addBlock(tx, fieldId, "gallery", 5);
			await tx
				.insert(schema.galleryContentBlocks)
				.values({ id: galleryId, caption: doc(link("gallery.example.com")) });
			await tx.insert(schema.galleryContentBlockItems).values({
				galleryContentBlockId: galleryId,
				imageId,
				position: 0,
				caption: doc(link("gallery-item.example.com")),
			});

			const heroId = await addBlock(tx, fieldId, "hero", 6);
			await tx.insert(schema.heroContentBlocks).values({
				id: heroId,
				title: "A hero",
				caption: doc(link("hero.example.com")),
				ctas: [
					{ label: "Apply", url: "hero-button.example.com" },
					{ label: "About", url: "/about" },
				],
			});

			const findings = await findTextLinksWithoutScheme(tx);
			const own = findings.filter((finding) => finding.entitySlug === slug);

			expect(own.map(({ href, location }) => [href, location])).toEqual([
				["embed.example.com", "embed_caption"],
				["gallery-item.example.com", "gallery_caption"],
				["gallery.example.com", "gallery_caption"],
				["hero-button.example.com", "hero_button"],
				["hero.example.com", "hero_caption"],
				["image.example.com", "image_caption"],
				["main-image.example.com", "main_image_caption"],
				["media-text-caption.example.com", "media_text_caption"],
				["media-text.example.com", "media_text"],
				["someone@example.com", "text"],
				["text.example.com/a", "text"],
			]);
			expect(own.at(-1)).toMatchObject({
				entityType: "news",
				status: "draft",
				suggestion: "https://text.example.com/a",
				text: "Website",
			});
			expect(own.at(-2)).toMatchObject({ suggestion: "mailto:someone@example.com" });
		});
	});

	it("ignores all other addresses", async () => {
		await withTransaction(async (tx) => {
			const { fieldId, slug } = await seedNews(tx);
			const textId = await addBlock(tx, fieldId, "rich_text", 0);
			await tx.insert(schema.richTextContentBlocks).values({
				id: textId,
				content: doc(
					link("https://example.com"),
					link("http://example.com"),
					link("mailto:someone@example.com"),
					link("/about"),
					link("#contact"),
				),
			});

			const findings = await findTextLinksWithoutScheme(tx);

			expect(
				findings.filter((finding) => finding.entitySlug === slug && finding.location === "text"),
			).toEqual([]);
		});
	});

	it("finds links in the captions of the media library", async () => {
		await withTransaction(async (tx) => {
			const { id } = await getAsset(tx);
			const label = f.string.uuid();
			await tx
				.update(schema.assets)
				.set({ label, caption: doc(link("asset.example.com")) })
				.where(eq(schema.assets.id, id));

			const findings = await findTextLinksWithoutScheme(tx);

			expect(findings.filter((finding) => finding.label === label)).toEqual([
				{
					entitySlug: null,
					entityType: null,
					href: "asset.example.com",
					label,
					location: "asset_caption",
					status: null,
					suggestion: "https://asset.example.com",
					text: "Website",
					unitType: null,
				},
			]);
		});
	});
});
