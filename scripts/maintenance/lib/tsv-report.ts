import * as fs from "node:fs/promises";
import * as path from "node:path";

function toTsvCell(value: string): string {
	return value.replaceAll("\t", " ").replaceAll(/\r?\n/g, " ");
}

export async function writeTsvReport(
	filePath: string,
	columns: ReadonlyArray<string>,
	rows: ReadonlyArray<ReadonlyArray<string>>,
): Promise<void> {
	const serialised = rows.map((cells) => cells.map((cell) => toTsvCell(cell)).join("\t"));

	await fs.mkdir(path.dirname(filePath), { recursive: true });
	await fs.writeFile(
		filePath,
		`${columns.join("\t")}\n${serialised.join("\n")}${serialised.length > 0 ? "\n" : ""}`,
		{ encoding: "utf-8" },
	);
}
