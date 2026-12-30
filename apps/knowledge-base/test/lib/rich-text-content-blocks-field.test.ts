import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { RichTextContentBlocksField } from "@/app/(app)/[locale]/(dashboard)/dashboard/_components/rich-text-content-blocks-field";

vi.mock("@dariah-eric/ui/rich-text-editor", () => {
	return { RichTextEditor: () => null, RichTextEditorToolbarButton: () => null };
});
vi.mock("@/app/(app)/[locale]/(dashboard)/dashboard/_components/block-asset-metadata", () => {
	return { BlockAssetMetadata: () => null };
});
vi.mock("@/app/(app)/[locale]/(dashboard)/dashboard/_components/media-library-dialog", () => {
	return { MediaLibraryDialog: () => null };
});

type Blocks = NonNullable<ComponentProps<typeof RichTextContentBlocksField>["initialBlocks"]>;

const text = {
	type: "doc",
	content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }],
};

const blocks: Blocks = [
	{ id: "1", type: "rich_text", content: text },
	{ id: "2", type: "image", content: { imageKey: "images/one" } },
	{ id: "3", type: "embed", content: { url: "https://example.com", title: "Example" } },
	{
		id: "4",
		type: "callout",
		content: { intent: "info" },
		children: [{ id: "4a", type: "rich_text", content: text }],
	},
	{ id: "5", type: "gallery", content: { layout: "grid", items: [{ imageKey: "images/two" }] } },
	{ id: "6", type: "media_text", content: { imageKey: "images/three", content: text } },
	{
		id: "7",
		type: "accordion",
		children: [
			{
				id: "7a",
				type: "accordion_item",
				content: { title: "Panel" },
				children: [{ id: "7b", type: "rich_text", content: text }],
			},
		],
	},
];

/** The block types the surrounding form submits when nothing was edited. */
function getSubmittedTypes(initialBlocks: Blocks): Array<string> {
	const html = renderToStaticMarkup(
		createElement(RichTextContentBlocksField, {
			"aria-label": "Description",
			initialAssets: [],
			initialBlocks,
			name: "description",
		}),
	);

	return [...html.matchAll(/value="([^"]*)"/g)].map((match) => {
		const value = match[1]!.replaceAll("&quot;", '"').replaceAll("&amp;", "&");

		return (JSON.parse(value) as { type: string }).type;
	});
}

describe("RichTextContentBlocksField", () => {
	it.each(blocks.map((block) => [block.type, block] as const))(
		"keeps an existing %s block when the form is saved again",
		(type, block) => {
			expect(getSubmittedTypes([block])).toEqual([type]);
		},
	);

	it("keeps the order of the blocks", () => {
		expect(getSubmittedTypes(blocks)).toEqual(blocks.map((block) => block.type));
	});
});
