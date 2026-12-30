import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { assert } from "@acdh-oeaw/lib";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";

/** A script which fails has to say so with its exit code, or its caller continues. */

const root = path.resolve(import.meta.dirname, "../../../..");
const tsx = path.join(root, "apps/knowledge-base/node_modules/.bin/tsx");
const timeout = 60_000;

let directory: string;

beforeEach(async () => {
	directory = await mkdtemp(path.join(tmpdir(), "scripts-"));
});

afterEach(async () => {
	await rm(directory, { recursive: true });
});

interface RunResult {
	exitCode: number | string | null | undefined;
	output: string;
}

/** Runs a command in the temporary directory. */
function run(
	command: string,
	args: Array<string>,
	env: Record<string, string> = {},
): Promise<RunResult> {
	return new Promise((resolve) => {
		// oxlint-disable-next-line node/no-process-env
		const childEnv = { ...process.env, ...env };
		const child = execFile(
			command,
			args,
			{ cwd: directory, env: childEnv, maxBuffer: 100 * 1024 * 1024 },
			(error, stdout, stderr) => {
				resolve({ exitCode: error?.code ?? child.exitCode, output: stdout + stderr });
			},
		);
	});
}

describe("i18n scripts", () => {
	it.each([
		["apps/knowledge-base", "convert"],
		["apps/knowledge-base", "extract"],
		["packages/ui", "convert"],
		["packages/ui", "extract"],
	])(
		"%s: %s-messages fails when the messages cannot be read",
		async (folder, name) => {
			const script = path.join(root, folder, `scripts/i18n/${name}-messages.ts`);

			const { exitCode, output } = await run(tsx, [script]);

			expect(output).toContain(`Failed to ${name} i18n messages.`);
			expect(exitCode).toBe(1);
		},
		timeout,
	);
});

describe("setup script", () => {
	it("stops when the database schema cannot be created", async () => {
		const pnpm = path.join(directory, "pnpm");
		await writeFile(pnpm, '#!/bin/sh\necho "$*" >> ./calls\n[ "$1" != "db:push" ]\n');
		await chmod(pnpm, 0o755);

		const { exitCode, output } = await run("/bin/sh", [path.join(root, "scripts/dev/setup.sh")], {
			PATH: `${directory}:/usr/bin:/bin`,
		});

		expect(output).not.toContain("Applied database migrations");
		expect(await readFile(path.join(directory, "calls"), { encoding: "utf-8" })).toBe(
			"storage:buckets:create\ndb:push\n",
		);
		expect(exitCode).toBe(1);
	});
});

describe("search index scripts", () => {
	let server: Server;
	let env: Record<string, string>;

	/** A search server with one outdated document, which accepts imports but no other changes. */
	beforeAll(async () => {
		server = createServer((request, response) => {
			const { pathname } = new URL(request.url!, "http://localhost");

			request.resume();
			response.setHeader("content-type", "application/json");

			if (request.method === "GET" && pathname.endsWith("/documents/export")) {
				response.setHeader("content-type", "text/plain");
				response.end('{"id":"outdated"}');
			} else if (request.method === "POST" && pathname.endsWith("/documents/import")) {
				response.setHeader("content-type", "text/plain");
				response.end('{"success":true}');
			} else {
				response.statusCode = 400;
				response.end('{"message":"Refused."}');
			}
		});

		await new Promise<void>((resolve) => {
			server.listen(0, "127.0.0.1", resolve);
		});

		/** Nothing listens there: the resources can only be read from the cache. */
		const unavailable = "http://127.0.0.1:1";

		env = {
			CAMPUS_API_BASE_URL: unavailable,
			EPISCIENCES_API_BASE_URL: unavailable,
			S3_ACCESS_KEY: "test",
			S3_BUCKET_NAME: "test",
			S3_HOST: "127.0.0.1",
			S3_PORT: "1",
			S3_SECRET_KEY: "test",
			SSHOC_MARKETPLACE_API_BASE_URL: unavailable,
			SSHOC_MARKETPLACE_BASE_URL: unavailable,
			TYPESENSE_ADMIN_API_KEY: "test",
			TYPESENSE_HOST: "127.0.0.1",
			TYPESENSE_PORT: String((server.address() as AddressInfo).port),
			TYPESENSE_PROTOCOL: "http",
			TYPESENSE_RESOURCE_COLLECTION_NAME: "resources",
			TYPESENSE_WEBSITE_COLLECTION_NAME: "website",
			ZENODO_API_BASE_URL: unavailable,
			ZOTERO_API_BASE_URL: unavailable,
			ZOTERO_GROUP_ID: "1",
		};
	});

	afterAll(() => {
		server.close();
	});

	function runIngest(name: string, ...args: Array<string>): Promise<RunResult> {
		return run(tsx, [path.join(root, `scripts/ingest/scripts/${name}.ts`), ...args], env);
	}

	/** One curriculum, because importing nothing is an error. */
	async function writeCache(): Promise<void> {
		const curriculum = {
			id: "test",
			title: "Test",
			summary: { content: "" },
			editors: [],
			tags: [],
		};

		for (const [key, items] of Object.entries({
			"campus/curricula": [curriculum],
			"campus/resources": [],
			"episciences/documents": [],
			"episciences/papers": [],
			"sshoc/items": [],
			"zenodo/records": [],
		})) {
			const file = path.join(directory, ".cache", `${key}.json`);
			await mkdir(path.dirname(file), { recursive: true });
			await writeFile(file, JSON.stringify(items));
		}
	}

	it(
		"fails when an entity cannot be updated",
		async () => {
			const entity = await db.query.entities.findFirst({
				where: { type: { type: "news" } },
				columns: { id: true },
			});
			assert(entity, "No news item found in database.");

			const { exitCode, output } = await runIngest(
				"ingest-search-index-entities",
				"--entityId",
				entity.id,
			);

			expect(output).toContain('"ok": false');
			expect(exitCode).toBe(1);
		},
		timeout,
	);

	it(
		"accepts options after the separator which pnpm passes on",
		async () => {
			const { output } = await runIngest("ingest-search-index-entities", "--", "--entityIds", ",");

			expect(output).toContain("Expected at least one entity id in --entityIds.");
		},
		timeout,
	);

	it(
		"fails when an outdated entity cannot be deleted",
		async () => {
			const { exitCode, output } = await runIngest("ingest-search-index-entities", "--all");

			expect(output).toContain('"failedCount": 1');
			expect(exitCode).toBe(1);
		},
		timeout,
	);

	/** The cache can be old, and documents which are not in it would be deleted. */
	it.each(["ingest-search-index", "ingest-search-index-resources"])(
		"%s only reads the cache when asked to",
		async (name) => {
			await writeCache();

			const { exitCode, output } = await runIngest(name);

			expect(output).not.toContain("Cache hit");
			expect(output).not.toContain("failedCount");
			expect(exitCode).toBe(1);
		},
		timeout,
	);

	/** The search server has a document of each source, and the cache only one of dariah-campus. */
	it.each(["ingest-search-index", "ingest-search-index-resources"])(
		"%s refuses to delete most documents of a source",
		async (name) => {
			await writeCache();

			const { exitCode, output } = await runIngest(name, "--use-cache");

			expect(output).toContain("zenodo (0 instead of 1)");
			expect(output).toContain("--force");
			expect(exitCode).toBe(1);
		},
		timeout,
	);

	it(
		"fails when an outdated resource cannot be deleted",
		async () => {
			await writeCache();

			const { exitCode, output } = await runIngest(
				"ingest-search-index-resources",
				"--use-cache",
				"--force",
			);

			expect(output).toContain('"failedCount": 2');
			expect(exitCode).toBe(1);
		},
		timeout,
	);

	it(
		"fails when the full index has outdated documents left",
		async () => {
			await writeCache();

			const { exitCode, output } = await runIngest("ingest-search-index", "--use-cache", "--force");

			expect(output).toContain("Synced 1 external resources");
			expect(output).not.toContain("Successfully ingested data.");
			expect(exitCode).toBe(1);
		},
		timeout,
	);
});

describe("audit of duplicate entities", () => {
	it(
		"accepts options after the separator which pnpm passes on",
		async () => {
			const script = path.join(root, "scripts/audit/scripts/audit-duplicate-entities.ts");

			const { output } = await run(tsx, [script, "--", "--min-score", "high"]);

			expect(output).toContain('Invalid --min-score: "high" is not a number.');
		},
		timeout,
	);
});

/** Without `--apply`, so nothing is changed. */
describe("deduplication of assets", () => {
	function runDeduplicate(...args: Array<string>): Promise<RunResult> {
		return run(
			tsx,
			[path.join(root, "scripts/maintenance/scripts/deduplicate-assets.ts"), ...args],
			{
				S3_ACCESS_KEY: "test",
				S3_BUCKET_NAME: "test",
				S3_HOST: "127.0.0.1",
				S3_PORT: "1",
				S3_SECRET_KEY: "test",
			},
		);
	}

	it.each([
		["separated by a space", ["--key", "images/test"]],
		["separated by an equals sign", ["--key=images/test"]],
		["after the separator which pnpm passes on", ["--", "--key", "images/test"]],
	])(
		"only includes duplicates of a key: %s",
		async (_, args) => {
			const { exitCode, output } = await runDeduplicate(...args);

			expect(output).toContain('Only includes duplicates with key "images/test".');
			expect(exitCode).toBe(0);
		},
		timeout,
	);

	it.each([
		["a mistyped option", ["--kye", "images/test"]],
		["an option without a value", ["--label"]],
		["an option with an empty value", ["--label="]],
	])(
		"fails for %s, instead of including all duplicates",
		async (_, args) => {
			const { exitCode, output } = await runDeduplicate(...args);

			expect(output).not.toContain("duplicate asset(s)");
			expect(exitCode).toBe(1);
		},
		timeout,
	);
});

/** Without `--apply`, so nothing is deleted. */
describe("cleanup of unused assets", () => {
	it(
		"fails for a mistyped option, instead of continuing without a backup",
		async () => {
			const script = path.join(root, "scripts/maintenance/scripts/clean-unused-assets.ts");

			const { exitCode, output } = await run(tsx, [script, "--bakcup"], {
				S3_ACCESS_KEY: "test",
				S3_BUCKET_NAME: "test",
				S3_HOST: "127.0.0.1",
				S3_PORT: "1",
				S3_SECRET_KEY: "test",
			});

			expect(output).not.toContain("unused asset(s)");
			expect(exitCode).toBe(1);
		},
		timeout,
	);
});
