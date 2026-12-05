import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import { log } from "@acdh-oeaw/lib";
import { importer } from "@dbml/core";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api-postgres";

import * as schema from "../lib/schema";

/**
 * Generates a dbml schema from the drizzle schema, without requiring a database connection.
 *
 * Diffs the drizzle schema against an empty one to get postgres ddl (what `drizzle-kit export`
 * does), then converts that to dbml with `@dbml/core`. All tables exported from `lib/schema.ts` are
 * picked up automatically.
 */
async function main() {
	const { positionals } = parseArgs({ allowPositionals: true });
	const out = positionals.at(0);

	const statements = await generateMigration(
		await generateDrizzleJson({}),
		await generateDrizzleJson(schema),
	);

	const dbml = importer.import(statements.join("\n"), "postgres");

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
