import { randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { describe, expect, it } from "vitest";

import { documentationPagesLifecycleAdapter } from "@/lib/data/documentation-pages.lifecycle-adapter";
import {
	createDraftDocument,
	discardDraftVersionForAdmin,
	ensureDraftVersion,
	getDocumentVersions,
	publishVersionForAdmin,
	touchVersion,
} from "@/lib/data/entity-lifecycle";
import {
	ensureEntityVersionField,
	upsertRichTextEntityVersionField,
} from "@/lib/data/entity-version-fields";
import { type Transaction, db } from "@/lib/db";
import { asc, eq, inArray } from "@/lib/db/sql";

/**
 * These tests need several connections which see the same document, so unlike the other lifecycle
 * tests they commit it, and delete it again afterwards.
 */

const admin = { role: "admin" } as const;
const adapter = documentationPagesLifecycleAdapter;

function toRichText(text: string): schema.RichTextContentBlock["content"] {
	return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

/** Saves like the edit forms do: the content blocks are replaced, not updated. */
async function save(tx: Transaction, documentId: string, text: string): Promise<void> {
	const draftId = await ensureDraftVersion(tx, documentId, adapter);
	const field = await ensureEntityVersionField(tx, draftId, "content");
	await tx.delete(schema.contentBlocks).where(eq(schema.contentBlocks.fieldId, field.id));
	await upsertRichTextEntityVersionField(tx, draftId, "content", toRichText(text));
	await touchVersion(tx, draftId);
}

function publish(tx: Transaction, documentId: string): Promise<string> {
	return publishVersionForAdmin(admin, tx, documentId, adapter);
}

/** The text of every block; `null` for a block without content. */
async function getTexts(versionId: string): Promise<Array<unknown>> {
	const rows = await db
		.select({ content: schema.richTextContentBlocks.content })
		.from(schema.contentBlocks)
		.innerJoin(schema.fields, eq(schema.fields.id, schema.contentBlocks.fieldId))
		.leftJoin(
			schema.richTextContentBlocks,
			eq(schema.richTextContentBlocks.id, schema.contentBlocks.id),
		)
		.where(eq(schema.fields.entityVersionId, versionId))
		.orderBy(asc(schema.contentBlocks.position));
	return rows.map((row) => row.content);
}

async function withDocument(fn: (documentId: string) => Promise<void>): Promise<void> {
	const documentId = await db.transaction(async (tx) => {
		const type = await tx.query.entityTypes.findFirst({
			where: { type: "documentation_pages" },
			columns: { id: true },
		});
		assert(type);
		const document = await createDraftDocument(tx, type.id, `test-concurrent-${randomUUID()}`);
		await tx.insert(schema.documentationPages).values({ id: document.versionId, title: "Test" });
		await save(tx, document.documentId, "first");
		return document.documentId;
	});

	try {
		await fn(documentId);
	} finally {
		await db.transaction(async (tx) => {
			const versions = await tx
				.select({ id: schema.entityVersions.id })
				.from(schema.entityVersions)
				.where(eq(schema.entityVersions.entityId, documentId));
			const versionIds = versions.map((version) => version.id);
			const fields = await tx
				.select({ id: schema.fields.id })
				.from(schema.fields)
				.where(inArray(schema.fields.entityVersionId, versionIds));
			await tx.delete(schema.contentBlocks).where(
				inArray(
					schema.contentBlocks.fieldId,
					fields.map((field) => field.id),
				),
			);
			await tx.delete(schema.fields).where(inArray(schema.fields.entityVersionId, versionIds));
			await tx
				.delete(schema.documentationPages)
				.where(inArray(schema.documentationPages.id, versionIds));
			await tx.delete(schema.entityVersions).where(eq(schema.entityVersions.entityId, documentId));
			await tx.delete(schema.entities).where(eq(schema.entities.id, documentId));
		});
	}
}

/**
 * Runs `first`, and starts `second` in another transaction before the first one commits. With the
 * lock, `second` waits; the pause gives it time to go wrong without.
 */
async function overlap<T>(
	first: (tx: Transaction) => Promise<unknown>,
	second: (tx: Transaction) => Promise<T>,
): Promise<PromiseSettledResult<T>> {
	let pending: Promise<Array<PromiseSettledResult<T>>> | undefined;
	await db.transaction(async (tx) => {
		await first(tx);
		pending = Promise.allSettled([db.transaction(second)]);
		await new Promise((resolve) => {
			setTimeout(resolve, 250);
		});
	});
	const [result] = (await pending) ?? [];
	assert(result);
	return result;
}

describe("concurrent changes of a document", () => {
	it("publishes the content of a save which is not committed yet", async () => {
		await withDocument(async (documentId) => {
			const result = await overlap(
				(tx) => save(tx, documentId, "second"),
				(tx) => publish(tx, documentId),
			);

			assert(result.status === "fulfilled", "Publishing failed.");
			expect(await getTexts(result.value)).toEqual([toRichText("second")]);
		});
	});

	it("does not change what is being published with a later save", async () => {
		await withDocument(async (documentId) => {
			const result = await overlap(
				(tx) => publish(tx, documentId),
				(tx) => save(tx, documentId, "second"),
			);

			expect(result.status).toBe("fulfilled");
			const { draftId, publishedId } = await db.transaction((tx) =>
				getDocumentVersions(tx, documentId),
			);
			assert(draftId);
			assert(publishedId);
			expect(await getTexts(publishedId)).toEqual([toRichText("first")]);
			expect(await getTexts(draftId)).toEqual([toRichText("second")]);
		});
	});

	it("creates one draft when a published document is opened twice", async () => {
		await withDocument(async (documentId) => {
			await db.transaction(async (tx) => {
				await publish(tx, documentId);
				await discardDraftVersionForAdmin(admin, tx, documentId, adapter);
			});

			let draftId: string | undefined;
			const result = await overlap(
				async (tx) => {
					draftId = await ensureDraftVersion(tx, documentId, adapter);
				},
				(tx) => ensureDraftVersion(tx, documentId, adapter),
			);

			expect(result).toEqual({ status: "fulfilled", value: draftId });
		});
	});

	it("saves into a new draft when the draft was discarded in the meantime", async () => {
		await withDocument(async (documentId) => {
			await db.transaction((tx) => publish(tx, documentId));

			const result = await overlap(
				(tx) => discardDraftVersionForAdmin(admin, tx, documentId, adapter),
				(tx) => save(tx, documentId, "second"),
			);

			expect(result.status).toBe("fulfilled");
			const { draftId } = await db.transaction((tx) => getDocumentVersions(tx, documentId));
			assert(draftId);
			expect(await getTexts(draftId)).toEqual([toRichText("second")]);
		});
	});
});
