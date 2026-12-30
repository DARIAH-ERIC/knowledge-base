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

vi.mock("@/app/(app)/[locale]/(dashboard)/dashboard/_lib/update-linked-social-media.action", () => {
	return { updateLinkedSocialMediaAction: vi.fn() };
});

vi.mock("@/app/(app)/[locale]/(dashboard)/dashboard/_lib/delete-linked-social-media.action", () => {
	return { deleteLinkedSocialMediaAction: vi.fn() };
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
	initialSocialMediaIds: ["one", "two"],
	initialSocialMediaItems: [],
	initialSocialMediaTotal: 0,
	selectedSocialMediaItems: [
		{ id: "one", name: "Account" },
		{
			id: "two",
			name: "Own account",
			editableRecord: {
				name: "Own account",
				url: "https://example.com",
				type: "website" as const,
				durationStart: null,
				durationEnd: null,
			},
		},
	],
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

	it("lets other users create records", () => {
		expect(renderToStaticMarkup(render(false))).toContain("Create social media");
	});

	it("lets other users edit and delete only the records they may change", () => {
		const html = renderToStaticMarkup(render(false));

		// One of the two linked accounts has an `editableRecord`.
		expect(html.match(/aria-label="Edit \{name\}"/g)).toHaveLength(1);
		expect(html.match(/aria-label="Delete \{name\}"/g)).toHaveLength(1);
	});

	it("does not link other users to pages which only administrators can open", () => {
		const html = renderToStaticMarkup(render(false));

		expect(html).toContain("Account");
		expect(html).not.toContain("/dashboard/administrator/");
	});
});
