import type { Database } from "@/middlewares/db";
import { db } from "@/services/db";

/**
 * Runs `fn` inside a transaction that is always rolled back. It reads from one snapshot of the
 * database, so counts stay the same when other test suites save something in the meantime.
 */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export async function withTransaction(fn: (db: Database) => Promise<void>) {
	try {
		await db.transaction(
			async (tx) => {
				await fn(tx as unknown as Database);
				tx.rollback();
			},
			{ isolationLevel: "repeatable read" },
		);
	} catch (error) {
		/** TransactionRollbackError */
		// oxlint-disable-next-line unicorn/no-instanceof-builtins
		if (error instanceof Error && error.message === "Rollback") {
			return;
		}

		throw error;
	}
}
