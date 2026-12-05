import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { log } from "@acdh-oeaw/lib";
import { importer } from "@dbml/core";

/**
 * Generates a dbml schema from the drizzle schema, without requiring a database connection.
 *
 * Exports the drizzle schema as postgres ddl with `drizzle-kit export`, then converts that to dbml
 * with `@dbml/core`. All tables exported from `lib/schema.ts` are picked up automatically.
 */
async function main() {
	const { positionals } = parseArgs({ allowPositionals: true });
	const out = positionals.at(0);

	const sql = execFileSync(
		join(import.meta.dirname, "..", "node_modules", ".bin", "drizzle-kit"),
		["export", "--dialect=postgresql", "--schema=./lib/schema.ts"],
		{ cwd: join(import.meta.dirname, ".."), encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 },
	);

	const dbml = importer.import(sql, "postgres");

	if (out != null) {
		await writeFile(out, dbml, { encoding: "utf-8" });
		log.success(`Successfully written dbml schema to "${out}".`);
	} else {
		log.success("Successfully generated dbml schema.\n", dbml);
	}
}

main().catch((error: unknown) => {
	log.error("Failed to generate dbml schema.\n", error);
	process.exitCode = 1;
});
