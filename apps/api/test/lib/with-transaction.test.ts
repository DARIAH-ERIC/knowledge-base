import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { db } from "@/services/db";
import { sql } from "@/services/db/sql";
import { withTransaction } from "~/test/lib/with-transaction";

describe("withTransaction", () => {
	/** In ci, other test suites use the same database at the same time. */
	it("does not see what others save in the meantime", async () => {
		/** An own table, so that this test does not affect others either. */
		const table = sql.identifier(`test_${randomUUID()}`);

		await db.execute(sql`CREATE TABLE ${table} (id INTEGER)`);

		try {
			await withTransaction(async (tx) => {
				const before = await tx.execute<{ id: number }>(sql`SELECT id FROM ${table}`);
				await db.execute(sql`INSERT INTO ${table} (id) VALUES (1)`);
				const after = await tx.execute<{ id: number }>(sql`SELECT id FROM ${table}`);

				expect(before.rows).toEqual([]);
				expect(after.rows).toEqual([]);
			});
		} finally {
			await db.execute(sql`DROP TABLE ${table}`);
		}
	});
});
