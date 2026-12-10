import type { DiagramSyntax } from "@dariah-eric/database/diagram-syntaxes";
import type { Viz } from "@viz-js/viz";

export type DiagramRenderResult =
	| { status: "success"; svg: SVGSVGElement }
	| { status: "failure"; message: string };

/**
 * Defaults every graph starts from, which its own source can override. A sans-serif face instead of
 * Graphviz's Times, from the names its text-width estimates know, so labels fit their shapes.
 */
const fontname = "Helvetica,Arial,sans-serif";

let vizLoading: Promise<Viz> | null = null;

/** Graphviz, compiled to WebAssembly and inlined into a 1 MB module, loaded on first use. */
function loadViz(): Promise<Viz> {
	vizLoading ??= import("@viz-js/viz").then(({ instance }) => instance());

	return vizLoading;
}

const removedElements = ["script", "foreignObject", "image", "iframe", "style"];

const black = new Set(["black", "#000000", "#000"]);

/**
 * Makes Graphviz's SVG safe to insert and lets it follow the page's colours.
 *
 * Safe: the source is authored text, and DOT can attach a link (`URL`, `href`) or an image to any
 * shape. Links are unwrapped — a diagram is a picture, not navigation — and anything that could
 * load or run something is dropped.
 *
 * Colours: Graphviz draws in black on a white sheet. The sheet is removed and black becomes
 * `currentColor`, so a diagram reads in both colour schemes; colours an author chose explicitly are
 * kept.
 */
export function sanitizeDiagramSvg(svg: SVGSVGElement): void {
	for (const element of svg.querySelectorAll(removedElements.join(","))) {
		element.remove();
	}

	for (const link of svg.querySelectorAll("a")) {
		link.replaceWith(...link.childNodes);
	}

	for (const element of [svg, ...svg.querySelectorAll("*")]) {
		for (const name of element.getAttributeNames()) {
			if (name.startsWith("on") || name === "href" || name === "xlink:href") {
				element.removeAttribute(name);
			}
		}

		for (const attribute of ["fill", "stroke"]) {
			const value = element.getAttribute(attribute);
			if (value != null && black.has(value.toLowerCase())) {
				element.setAttribute(attribute, "currentColor");
			}
		}

		if (element.localName === "text" && !element.hasAttribute("fill")) {
			element.setAttribute("fill", "currentColor");
		}
	}

	// The sheet: the first shape of the graph's own group, painted white.
	const sheet = svg.querySelector(":scope > g.graph > polygon");
	if (sheet?.getAttribute("fill")?.toLowerCase() === "white") {
		sheet.setAttribute("fill", "none");
		sheet.setAttribute("stroke", "none");
	}
}

async function renderGraphviz(source: string): Promise<DiagramRenderResult> {
	const viz = await loadViz();
	const result = viz.render(source, {
		edgeAttributes: { fontname },
		format: "svg",
		graphAttributes: { fontname },
		nodeAttributes: { fontname },
	});

	if (result.status === "failure") {
		const message = result.errors
			.filter((error) => error.level !== "warning")
			.map((error) => error.message.trim())
			.join("\n");

		return { status: "failure", message: message || "The diagram could not be drawn." };
	}

	const document = new DOMParser().parseFromString(result.output, "image/svg+xml");
	const svg = document.documentElement;

	if (!(svg instanceof SVGSVGElement)) {
		return { status: "failure", message: "The diagram could not be drawn." };
	}

	sanitizeDiagramSvg(svg);

	return { status: "success", svg };
}

/** One renderer per syntax, so a syntax added to the stored list fails the build until it is drawn. */
const renderers: Record<DiagramSyntax, (source: string) => Promise<DiagramRenderResult>> = {
	graphviz: renderGraphviz,
};

/**
 * Draws a diagram's source as a sanitized SVG element, or explains why it could not.
 *
 * Never throws for bad input: a syntax error is an ordinary result an author is shown while typing.
 */
export async function renderDiagram(
	syntax: DiagramSyntax,
	source: string,
): Promise<DiagramRenderResult> {
	if (source.trim() === "") {
		return { status: "failure", message: "The diagram has no source yet." };
	}

	return renderers[syntax](source);
}
