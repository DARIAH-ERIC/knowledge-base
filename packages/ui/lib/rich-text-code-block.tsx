import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import {
	NodeViewContent,
	type NodeViewProps,
	NodeViewWrapper,
	ReactNodeViewRenderer,
} from "@tiptap/react";
import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import latex from "highlight.js/lib/languages/latex";
import markdown from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import r from "highlight.js/lib/languages/r";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import xquery from "highlight.js/lib/languages/xquery";
import yaml from "highlight.js/lib/languages/yaml";
import { createLowlight } from "lowlight";
import { CheckIcon, ChevronDownIcon, CopyIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from "@/lib/menu";

/**
 * The languages an author can mark a code block as, in the order the picker lists them.
 *
 * The `id` is what is stored in `attrs.language`, and so what the website receives: it names the
 * language, not a highlighter's grammar, so the site is free to highlight with something else (it
 * uses Shiki). SPARQL and Turtle have no highlight.js grammar, so the editor shows them
 * unhighlighted — the label is still worth storing, because the site can do better.
 *
 * A block with no language (`null`) is plain text, which is also what a language outside this list
 * becomes: see {@link normalizeCodeBlockLanguage}.
 */
export const codeBlockLanguages = [
	{ id: "bash", label: "Shell", aliases: ["sh", "shell", "zsh", "console"] },
	{ id: "css", label: "CSS", aliases: [] },
	{ id: "html", label: "HTML", aliases: ["htm"] },
	{ id: "javascript", label: "JavaScript", aliases: ["js", "jsx", "mjs", "cjs"] },
	{ id: "json", label: "JSON", aliases: ["jsonc", "json5"] },
	{ id: "latex", label: "LaTeX", aliases: ["tex"] },
	{ id: "markdown", label: "Markdown", aliases: ["md"] },
	{ id: "python", label: "Python", aliases: ["py"] },
	{ id: "r", label: "R", aliases: [] },
	{ id: "sparql", label: "SPARQL", aliases: ["rq"] },
	{ id: "sql", label: "SQL", aliases: ["postgresql", "postgres", "mysql", "sqlite"] },
	{ id: "turtle", label: "Turtle", aliases: ["ttl"] },
	{
		id: "typescript",
		label: "TypeScript",
		aliases: ["ts", "tsx", "mts", "cts", "typescriptreact"],
	},
	{ id: "xml", label: "XML / TEI", aliases: ["tei", "xsl", "xslt", "svg"] },
	{ id: "xquery", label: "XQuery", aliases: ["xq", "xql"] },
	{ id: "yaml", label: "YAML", aliases: ["yml"] },
] as const;

export type CodeBlockLanguage = (typeof codeBlockLanguages)[number]["id"];

const languageByName = new Map<string, CodeBlockLanguage>(
	codeBlockLanguages.flatMap((language) => [
		[language.id, language.id],
		...language.aliases.map((alias) => [alias, language.id] as const),
	]),
);

/**
 * Maps whatever names a code block's language — a fence info string (` ```py `), a pasted
 * `class="language-js"`, VS Code's mode name — to one of {@link codeBlockLanguages}, or `null`
 * (plain text) for anything else, so the stored value is always one the website knows.
 */
export function normalizeCodeBlockLanguage(value: unknown): CodeBlockLanguage | null {
	if (typeof value !== "string") {
		return null;
	}

	return languageByName.get(value.trim().toLowerCase()) ?? null;
}

export function getCodeBlockLanguageLabel(language: CodeBlockLanguage | null): string {
	return codeBlockLanguages.find((entry) => entry.id === language)?.label ?? "Plain text";
}

const lowlight = createLowlight({
	bash,
	css,
	html: xml,
	javascript,
	json,
	latex,
	markdown,
	python,
	r,
	sql,
	typescript,
	xml,
	xquery,
	yaml,
});

/**
 * The lowlight instance handed to the extension, minus its guesswork.
 *
 * For a block whose language it has no grammar for — plain text, SPARQL, Turtle — the extension
 * falls back to `highlightAuto`, which colours the text as whichever registered language it most
 * resembles. A paragraph of prose would come out as Markdown and a SPARQL query as SQL, so those
 * blocks are left unhighlighted instead.
 */
const lowlightWithoutAutoDetection = {
	highlight: lowlight.highlight,
	listLanguages: lowlight.listLanguages,
	registered: lowlight.registered,
	highlightAuto(value: string) {
		return {
			type: "root",
			children: [{ type: "text", value }],
			data: { language: undefined, relevance: 0 },
		};
	},
};

const codeBlockLanguageNormalizerKey = new PluginKey("codeBlockLanguageNormalizer");

/**
 * Rewrites every code block's language to a {@link normalizeCodeBlockLanguage}d one after each
 * change, whichever way the block arrived: the ` ``` ` input rule, pasted HTML, or the extension's
 * own VS Code paste handler, which all pass the raw name through.
 *
 * A document opened from storage is not touched until it is edited, so a block stored with some
 * other language keeps it until then; the node view shows it as plain text, which is how the
 * website treats an unknown language too.
 */
export const CodeBlockLanguageNormalizer = new Plugin({
	key: codeBlockLanguageNormalizerKey,
	appendTransaction(transactions, _oldState, newState) {
		if (!transactions.some((transaction) => transaction.docChanged)) {
			return null;
		}

		const { tr } = newState;

		newState.doc.descendants((node: ProseMirrorNode, pos: number) => {
			if (node.type.name === "codeBlock") {
				const language = normalizeCodeBlockLanguage(node.attrs.language);
				if (language !== node.attrs.language) {
					tr.setNodeMarkup(pos, undefined, { ...node.attrs, language });
				}
				return false;
			}

			// Code blocks are blocks: nothing inside a textblock can hold one.
			return !node.isTextblock;
		});

		return tr.docChanged ? tr : null;
	},
});

function CodeBlockNodeView({ editor, node, updateAttributes }: Readonly<NodeViewProps>): ReactNode {
	const language = normalizeCodeBlockLanguage(node.attrs.language);
	const label = getCodeBlockLanguageLabel(language);
	const [hasCopied, setHasCopied] = useState(false);

	async function copy() {
		try {
			await navigator.clipboard.writeText(node.textContent);
			setHasCopied(true);
		} catch {
			// Denied, or unavailable on an insecure origin: nothing was copied, so no tick.
		}
	}

	useEffect(() => {
		if (!hasCopied) {
			return;
		}

		const timeout = setTimeout(() => {
			setHasCopied(false);
		}, 2000);

		return () => {
			clearTimeout(timeout);
		};
	}, [hasCopied]);

	return (
		<NodeViewWrapper aria-label={`Code block: ${label}`} className="group relative" role="group">
			{/*
			    Chrome, not content: `contentEditable={false}` keeps ProseMirror from treating the
			    controls as part of the code. They sit over the block's top edge, which the `pre` makes room
			    for, so they never cover the first line.
			*/}
			<div
				className="absolute inset-e-2 inset-bs-2 z-10 flex items-center gap-x-1 text-xs text-neutral-300"
				contentEditable={false}
			>
				{editor.isEditable ? (
					<Menu>
						<MenuTrigger
							aria-label={`Code language: ${label}`}
							className="inline-flex cursor-pointer items-center gap-x-1 rounded-sm px-1.5 py-0.5 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							{label}
							<ChevronDownIcon className="block-3 inline-3" />
						</MenuTrigger>
						<MenuContent
							disallowEmptySelection={true}
							placement="bottom end"
							selectedKeys={[language ?? "plaintext"]}
							selectionMode="single"
						>
							<MenuItem
								id="plaintext"
								onAction={() => {
									updateAttributes({ language: null });
								}}
							>
								<MenuLabel>{"Plain text"}</MenuLabel>
							</MenuItem>
							{codeBlockLanguages.map((entry) => (
								<MenuItem
									key={entry.id}
									id={entry.id}
									onAction={() => {
										updateAttributes({ language: entry.id });
									}}
								>
									<MenuLabel>{entry.label}</MenuLabel>
								</MenuItem>
							))}
						</MenuContent>
					</Menu>
				) : (
					<span className="px-1.5 py-0.5">{label}</span>
				)}
				<button
					aria-label={hasCopied ? "Copied" : "Copy code"}
					className="rounded-sm p-1 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					onClick={() => {
						void copy();
					}}
					type="button"
				>
					{hasCopied ? (
						<CheckIcon className="block-3.5 inline-3.5" />
					) : (
						<CopyIcon className="block-3.5 inline-3.5" />
					)}
				</button>
			</div>
			<pre className="pbs-10!" spellCheck={false}>
				<NodeViewContent<"code">
					as="code"
					className={language != null ? `language-${language}` : undefined}
				/>
			</pre>
		</NodeViewWrapper>
	);
}

/**
 * A block of preformatted code, marked with the language it is written in.
 *
 * Keeps the starter kit's node name and shape — `{ type: "codeBlock", attrs: { language } }`
 * holding plain text — so the code blocks documents already hold (the ` ``` ` input rule has always
 * made them) stay valid. Highlighting is a decoration in the editor and is never stored: the
 * website highlights from the language and the text.
 *
 * Tab still moves focus rather than indenting: a code block that swallowed Tab would trap a
 * keyboard user inside the editor.
 */
export const CodeBlockNode = CodeBlockLowlight.extend({
	addNodeView() {
		return ReactNodeViewRenderer(CodeBlockNodeView);
	},
	addProseMirrorPlugins() {
		return [...(this.parent?.() ?? []), CodeBlockLanguageNormalizer];
	},
}).configure({
	defaultLanguage: null,
	lowlight: lowlightWithoutAutoDetection,
});
