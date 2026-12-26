import * as path from "node:path";

import base from "@dariah-eric/configs/oxlint/base";
import drizzle from "@dariah-eric/configs/oxlint/drizzle";
import nextjs from "@dariah-eric/configs/oxlint/nextjs";
import playwright from "@dariah-eric/configs/oxlint/playwright";
import react from "@dariah-eric/configs/oxlint/react";
import regexp from "@dariah-eric/configs/oxlint/regexp";
import tailwindcss from "@dariah-eric/configs/oxlint/tailwindcss";
import turbo from "@dariah-eric/configs/oxlint/turbo";
import { defineConfig } from "oxlint";

const configs = [base, drizzle, nextjs, playwright, react, regexp, turbo];

/**
 * Avoid issues with synckit in github actions.
 *
 * @see {@link https://github.com/schoero/eslint-plugin-better-tailwindcss/issues/261}
 * @see {@link https://github.com/schoero/eslint-plugin-better-tailwindcss/issues/341}
 */
// oxlint-disable-next-line node/no-process-env
if (process.env.CI == null) {
	// oxlint-disable-next-line typescript/no-explicit-any typescript/no-unsafe-argument
	configs.push(tailwindcss as any);
}

const config = defineConfig({
	extends: configs,
	rules: {
		"no-restricted-imports": ["error", { patterns: [{ group: ["./*", "../*"] }] }],
	},
	overrides: [
		{
			/** Route handlers must not accept sessions which have not passed two-factor. */
			files: ["app/api/**"],
			rules: {
				"no-restricted-imports": [
					"error",
					{
						paths: [
							{
								name: "@/lib/auth/session",
								importNames: ["getCurrentSession"],
								message: "Use `getApiSession`, which also requires two-factor.",
							},
						],
						patterns: [{ group: ["./*", "../*"] }],
					},
				],
			},
		},
		{
			/**
			 * Admin pages read through the gated `...ForAdmin` loaders in `lib/data`, which check the
			 * user's role. A query in the page itself would only be protected by the layout, and layouts
			 * are a fallback, not a permission gate.
			 */
			files: [
				"app/(app)/[[]locale]/(dashboard)/dashboard/administrator/**/page.tsx",
				"app/(app)/[[]locale]/(dashboard)/dashboard/website/**/page.tsx",
			],
			rules: {
				"no-restricted-imports": [
					"error",
					{
						paths: [
							{
								name: "@/lib/db",
								message: "Query in a gated `...ForAdmin` loader in `lib/data` instead.",
							},
							{
								name: "@dariah-eric/database/client",
								message: "Query in a gated `...ForAdmin` loader in `lib/data` instead.",
							},
						],
						patterns: [{ group: ["./*", "../*"] }],
					},
				],
			},
		},
		{
			/**
			 * Dashboard images are imgproxy/S3 urls rendered at known sizes (previews, detail headers,
			 * the focal-point editor's overlay), where `next/image` adds nothing.
			 */
			files: ["app/(app)/[[]locale]/(dashboard)/**"],
			rules: {
				"nextjs/no-img-element": "off",
			},
		},
	],
	settings: {
		"better-tailwindcss": {
			cwd: import.meta.dirname,
			entryPoint: path.join(import.meta.dirname, "./styles/index.css"),
		},
	},
});

export default config;
