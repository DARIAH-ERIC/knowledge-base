import { type ReactElement, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => {
	return {
		useExtracted() {
			return (key: string) => key;
		},
		useFormatter() {
			return {};
		},
		useTranslations() {
			return (key: string) => key;
		},
		useLocale() {
			return "en";
		},
	};
});

vi.mock("@/lib/navigation/navigation", () => {
	return {
		LocaleLink(props: { href: string; children?: unknown }) {
			return createElement("a", { href: props.href });
		},
		useRouter: vi.fn(),
	};
});

vi.mock("@/app/(app)/[locale]/(dashboard)/dashboard/_lib/create-social-media.action", () => {
	return { createSocialMediaAction: vi.fn() };
});

vi.mock("@/app/(app)/[locale]/(dashboard)/dashboard/_components/image-select-field", () => {
	return {
		ImageSelectField() {
			return null;
		},
	};
});

vi.mock(
	"@/app/(app)/[locale]/(dashboard)/dashboard/_components/rich-text-content-blocks-field",
	() => {
		return {
			RichTextContentBlocksField() {
				return null;
			},
		};
	},
);

/** Shows the selected items only, as the real list needs a browser to render them. */
vi.mock("@dariah-eric/ui/async-list-select", () => {
	return {
		AsyncListSelect(props: {
			renderSelectedItem: (item: unknown) => ReactElement;
			selectedItems: Array<unknown>;
		}) {
			return props.selectedItems.map((item) => props.renderSelectedItem(item));
		},
	};
});

const { InstitutionFormFields } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/institutions/_components/institution-form");
const { NationalConsortiumForm } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/national-consortia/_components/national-consortium-form");
const { ProjectFormFields } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/projects/_components/project-form");
const { WorkingGroupForm } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/working-groups/_components/working-group-form");

const props = {
	formAction: vi.fn(),
	initialAssets: [],
	initialSocialMediaIds: ["one"],
	initialSocialMediaItems: [],
	initialSocialMediaTotal: 0,
	selectedSocialMediaItems: [{ id: "one", name: "Account" }],
};

const forms = [
	{
		name: "institution",
		render: (showSlug: boolean) => createElement(InstitutionFormFields, { ...props, showSlug }),
	},
	{
		name: "national consortium",
		render: (showSlug: boolean) => createElement(NationalConsortiumForm, { ...props, showSlug }),
	},
	{
		name: "project",
		render: (showSlug: boolean) =>
			createElement(ProjectFormFields, { ...props, scopes: [], showSlug }),
	},
	{
		name: "working group",
		render: (showSlug: boolean) => createElement(WorkingGroupForm, { ...props, showSlug }),
	},
];

/** Forms for users who are not administrators set `showSlug` to `false`. */
describe.each(forms)("social media in the $name form", ({ render }) => {
	it("lets administrators create and open records", () => {
		const html = renderToStaticMarkup(render(true));

		expect(html).toContain("Create social media");
		expect(html).toContain("/dashboard/administrator/social-media/one/edit");
	});

	it("does not offer other users what only administrators can do", () => {
		const html = renderToStaticMarkup(render(false));

		expect(html).toContain("Account");
		expect(html).not.toContain("Create social media");
		expect(html).not.toContain("/dashboard/administrator/");
	});
});
