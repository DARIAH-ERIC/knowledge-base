import { randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import {
	type DeleteUnusedAssetsOptions,
	deleteUnusedAssets,
} from "@dariah-eric/database/asset-cleanup-service";
import * as schema from "@dariah-eric/database/schema";
import { describe, expect, it } from "vitest";

import type { Transaction } from "@/lib/db";
import { eq, inArray } from "@/lib/db/sql";
import { seedUnit } from "@/test/lib/seed-relations";
import { withTransaction } from "@/test/lib/with-transaction";

interface Asset {
	id: string;
	key: string;
}

async function createAsset(tx: Transaction): Promise<Asset> {
	const key = `images/${randomUUID()}.jpg`;
	const [asset] = await tx
		.insert(schema.assets)
		.values({ key, label: key, mimeType: "image/jpeg" })
		.returning({ id: schema.assets.id, key: schema.assets.key });
	assert(asset);
	return asset;
}

async function useAsImage(tx: Transaction, asset: Asset): Promise<void> {
	const documentId = await seedUnit(tx, "institution");
	const version = await tx.query.entityVersions.findFirst({
		where: { entityId: documentId },
		columns: { id: true },
	});
	assert(version);
	await tx
		.update(schema.organisationalUnits)
		.set({ imageId: asset.id })
		.where(eq(schema.organisationalUnits.id, version.id));
}

async function useInText(tx: Transaction, asset: Asset): Promise<void> {
	const { id } = await createAsset(tx);
	await tx
		.update(schema.assets)
		.set({
			caption: { type: "doc", content: [{ type: "assetImage", attrs: { imageKey: asset.key } }] },
		})
		.where(eq(schema.assets.id, id));
}

/** Deletes two unused assets, and calls `onDelete` whenever a file is deleted from the storage. */
async function deleteAssets(
	tx: Transaction,
	assets: [Asset, Asset],
	onDelete: (asset: Asset, other: Asset) => Promise<void>,
	options?: Partial<DeleteUnusedAssetsOptions>,
) {
	const deletedKeys: Array<string> = [];
	const result = await deleteUnusedAssets(
		tx,
		assets.map((asset) => asset.id),
		{
			...options,
			async deleteObject(key) {
				const [asset, other] = assets[0].key === key ? assets : [assets[1], assets[0]];
				await onDelete(asset, other);
				deletedKeys.push(key);
			},
		},
	);
	const ids = assets.map((asset) => asset.id);
	const remaining = await tx
		.select({ key: schema.assets.key })
		.from(schema.assets)
		.where(inArray(schema.assets.id, ids));
	const auditLogs = await tx
		.select({ subjectId: schema.auditLogs.subjectId })
		.from(schema.auditLogs)
		.where(inArray(schema.auditLogs.subjectId, ids));

	return { auditLogs, deletedKeys, remainingKeys: remaining.map((asset) => asset.key), result };
}

describe("deleteUnusedAssets", () => {
	it.each([
		["as an image", useAsImage],
		["in a text", useInText],
	])("keeps an asset which is used %s after the deletion has started", async (_name, use) => {
		await withTransaction(async (tx) => {
			const assets: [Asset, Asset] = [await createAsset(tx), await createAsset(tx)];
			const used: Array<Asset> = [];

			const { auditLogs, deletedKeys, remainingKeys, result } = await deleteAssets(
				tx,
				assets,
				async (_asset, other) => {
					if (used.length === 0) {
						used.push(other);
						await use(tx, other);
					}
				},
			);

			const [{ id, key }] = used as [Asset];
			const deleted = assets.find((asset) => asset.id !== id)!;
			expect(deletedKeys).toEqual([deleted.key]);
			expect(remainingKeys).toEqual([key]);
			expect(auditLogs).toEqual([{ subjectId: deleted.id }]);
			expect(result).toMatchObject({ deletedCount: 1, skippedIds: [id], failedIds: [] });
		});
	});

	/** Otherwise the file is lost when the asset cannot be deleted from the database. */
	it("deletes the file last", async () => {
		await withTransaction(async (tx) => {
			const assets: [Asset, Asset] = [await createAsset(tx), await createAsset(tx)];

			const { deletedKeys } = await deleteAssets(tx, assets, async (asset) => {
				const rows = await tx
					.select({ id: schema.assets.id })
					.from(schema.assets)
					.where(eq(schema.assets.id, asset.id));
				expect(rows).toEqual([]);
			});

			expect(deletedKeys).toHaveLength(2);
		});
	});

	it("keeps an asset when its file cannot be deleted", async () => {
		await withTransaction(async (tx) => {
			const assets: [Asset, Asset] = [await createAsset(tx), await createAsset(tx)];
			const [failing, other] = assets;

			const { auditLogs, remainingKeys, result } = await deleteAssets(tx, assets, (asset) =>
				asset === failing ? Promise.reject(new Error("Unavailable")) : Promise.resolve(),
			);

			expect(remainingKeys).toEqual([failing.key]);
			expect(auditLogs).toEqual([{ subjectId: other.id }]);
			expect(result).toMatchObject({ deletedCount: 1, skippedIds: [], failedIds: [failing.id] });
		});
	});

	it("keeps an asset when its backup fails", async () => {
		await withTransaction(async (tx) => {
			const assets: [Asset, Asset] = [await createAsset(tx), await createAsset(tx)];
			const [failing, other] = assets;

			const { deletedKeys, remainingKeys, result } = await deleteAssets(
				tx,
				assets,
				() => Promise.resolve(),
				{
					onBeforeDelete: (asset) =>
						asset.id === failing.id ? Promise.reject(new Error("Disk full")) : Promise.resolve(),
				},
			);

			expect(deletedKeys).toEqual([other.key]);
			expect(remainingKeys).toEqual([failing.key]);
			expect(result).toMatchObject({ deletedCount: 1, failedIds: [failing.id] });
		});
	});
});
