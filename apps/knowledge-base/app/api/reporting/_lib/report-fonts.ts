import { readFile } from "node:fs/promises";
import path from "node:path";

export interface ReportFonts {
	regular: Buffer;
	bold: Buffer;
}

let fonts: Promise<ReportFonts> | null = null;

function loadFont(fileName: string): Promise<Buffer> {
	return readFile(path.join(process.cwd(), "public/assets/fonts", fileName));
}

/**
 * The fonts embedded in report PDFs. The ones built into PDF readers only have the letters of
 * Western European languages (Windows-1252), and pdfkit garbles text with any other letter. Cached
 * for the process, unless loading them fails.
 */
export function loadReportFonts(): Promise<ReportFonts> {
	fonts ??= Promise.all([loadFont("inter-regular.ttf"), loadFont("inter-semibold.ttf")]).then(
		([regular, bold]) => {
			return { regular, bold };
		},
		(error: unknown) => {
			fonts = null;
			throw error;
		},
	);

	return fonts;
}
