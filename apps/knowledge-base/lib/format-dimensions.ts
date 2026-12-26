/**
 * The asset's pixel dimensions, for the metadata lines that already state its file size. Authors
 * read these to tell whether an asset is large enough for the placement they are filling - a file
 * size cannot answer that on its own.
 *
 * Null for vector images, which have no raster resolution. Callers drop the segment rather than
 * rendering a placeholder, so a logo in SVG does not read as an asset with broken metadata.
 */
export function formatDimensions(
	width: number | null | undefined,
	height: number | null | undefined,
): string | null {
	if (width == null || height == null) {
		return null;
	}

	return `${String(width)} × ${String(height)}`;
}
