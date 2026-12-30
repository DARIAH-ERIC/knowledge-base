import type { AsyncOption, AsyncOptionsFetchPageParams } from "@dariah-eric/ui/use-async-options";
import { type ReactNode, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

type FetchPage = (
	params: AsyncOptionsFetchPageParams,
) => Promise<{ items: Array<AsyncOption>; total: number }>;

/** The option loaders the page hands to its pickers, by label. */
const { pickers } = vi.hoisted(() => {
	const pickers = new Map<string, unknown>();
	return { pickers };
});

vi.mock("@dariah-eric/ui/async-select", () => {
	return {
		AsyncSelect(props: { label: string; fetchPage: unknown }) {
			pickers.set(props.label, props.fetchPage);
			return null;
		},
	};
});

vi.mock("@dariah-eric/ui/modal", () => {
	function Children(props: { children?: ReactNode }) {
		return props.children;
	}
	function Empty() {
		return null;
	}
	return {
		ModalBody: Children,
		ModalClose: Empty,
		ModalContent: Children,
		ModalFooter: Empty,
		ModalHeader: Empty,
	};
});

vi.mock("next-intl", () => {
	return {
		useExtracted() {
			return (key: string) => key;
		},
		useFormatter() {
			return {};
		},
		useLocale() {
			return "en";
		},
		useTranslations() {
			return (key: string) => key;
		},
	};
});

vi.mock("@/lib/navigation/navigation", () => {
	return { useRouter: vi.fn() };
});

vi.mock("@/app/(app)/[locale]/(dashboard)/dashboard/_components/use-url-paginated-search", () => {
	return { useUrlPaginatedSearch: vi.fn().mockReturnValue({}) };
});

vi.mock("@/app/(app)/[locale]/(dashboard)/dashboard/_components/entity-list", () => {
	function Empty() {
		return null;
	}
	return {
		DownloadJsonLink: Empty,
		EntityDeleteModal: Empty,
		EntityListHeader: Empty,
		EntityListPagination: Empty,
		EntityListSearchField: Empty,
		RowActionsMenu: Empty,
	};
});

vi.mock(
	"@/app/(app)/[locale]/(dashboard)/dashboard/administrator/project-partners/_lib/delete-project-partner.action",
	() => {
		return { deleteProjectPartnerAction: vi.fn() };
	},
);

vi.mock(
	"@/app/(app)/[locale]/(dashboard)/dashboard/administrator/project-partners/_lib/upsert-project-partner.action",
	() => {
		return { upsertProjectPartnerAction: vi.fn() };
	},
);

const { ProjectPartnersPage } =
	await import("@/app/(app)/[locale]/(dashboard)/dashboard/administrator/project-partners/_components/project-partners-page");

/** Loads options like the picker with this label does, for a given api response. */
async function loadOptions(label: string, item: Record<string, unknown>) {
	renderToStaticMarkup(
		createElement(ProjectPartnersPage, {
			projectPartners: { data: [], limit: 10, offset: 0, total: 0 },
			roles: [],
			dir: "asc",
			page: 1,
			q: "",
			sort: "projectName",
		}),
	);

	vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ items: [item], total: 1 })));

	const fetchPage = pickers.get(label) as FetchPage;
	const { items } = await fetchPage({
		limit: 10,
		offset: 0,
		q: "",
		signal: new AbortController().signal,
	});

	return items;
}

describe("ProjectPartnersPage", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("offers projects which can be selected", async () => {
		const items = await loadOptions("Project", { id: "project", name: "Project" });

		expect(items).toEqual([expect.objectContaining({ id: "project", name: "Project" })]);
	});

	it("offers organisations which can be selected", async () => {
		const items = await loadOptions("Partner", { documentId: "unit", name: "Unit" });

		expect(items).toEqual([expect.objectContaining({ id: "unit", name: "Unit" })]);
	});
});
