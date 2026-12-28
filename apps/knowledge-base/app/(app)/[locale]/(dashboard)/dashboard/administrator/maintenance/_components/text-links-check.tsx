"use client";

import { Badge } from "@dariah-eric/ui/badge";
import { Link } from "@dariah-eric/ui/link";
import {
	Table,
	TableBody,
	TableCell,
	TableColumn,
	TableHeader,
	TableRow,
} from "@dariah-eric/ui/table";
import { useExtracted } from "next-intl";
import { Fragment, type ReactNode } from "react";

import { Paginate } from "@/app/(app)/[locale]/(dashboard)/dashboard/_components/paginate";
import { useClientPagination } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_lib/use-client-pagination";
import type { TextLinkFinding, TextLinkLocation } from "@/lib/data/data-integrity";
import { getEntityDetailHref } from "@/lib/entity-detail-href";

interface TextLinksCheckProps {
	findings: Array<TextLinkFinding>;
}

function getHref(finding: TextLinkFinding): string | null {
	if (finding.entityType == null || finding.entitySlug == null) {
		return `/dashboard/website/assets?${new URLSearchParams({ q: finding.label }).toString()}`;
	}

	return getEntityDetailHref({
		entityType: finding.entityType,
		unitType: finding.unitType,
		slug: finding.entitySlug,
	});
}

export function TextLinksCheck(props: Readonly<TextLinksCheckProps>): ReactNode {
	const { findings } = props;

	const t = useExtracted();

	const locationLabels: Record<TextLinkLocation, string> = {
		asset_caption: t("Caption in the media library"),
		embed_caption: t("Embed caption"),
		gallery_caption: t("Gallery caption"),
		hero_button: t("Hero button"),
		hero_caption: t("Hero caption"),
		image_caption: t("Image caption"),
		main_image_caption: t("Main image caption"),
		media_text: t("Text beside an image"),
		media_text_caption: t("Caption of an image with text"),
		text: t("Text"),
	};

	const { page, pageItems, perPage, setPage, totalItems, totalPages } = useClientPagination(
		findings.map((finding, index) => {
			return { ...finding, id: String(index) };
		}),
	);

	return (
		<Fragment>
			<Table
				aria-label={t("Links in texts")}
				className="[--gutter:var(--layout-padding)] sm:[--gutter:var(--layout-padding)]"
			>
				<TableHeader>
					<TableColumn id="record" isRowHeader={true}>
						{t("Record")}
					</TableColumn>
					<TableColumn id="location">{t("Location")}</TableColumn>
					<TableColumn id="text">{t("Linked text")}</TableColumn>
					<TableColumn id="address">{t("Address")}</TableColumn>
					<TableColumn id="suggestion">{t("Suggestion")}</TableColumn>
				</TableHeader>
				<TableBody
					items={pageItems}
					renderEmptyState={() => (
						<p className="p-(--gutter) text-sm text-muted-fg">
							{t("No data-integrity issues found.")}
						</p>
					)}
				>
					{(finding) => {
						const href = getHref(finding);

						return (
							<TableRow id={finding.id}>
								<TableCell>
									<div className="flex flex-col items-start gap-y-1 min-inline-0">
										<div className="truncate max-inline-80" title={finding.label}>
											{href != null ? (
												<Link className="underline" href={href}>
													{finding.label}
												</Link>
											) : (
												finding.label
											)}
										</div>
										{finding.status != null ? (
											<Badge intent="secondary">{finding.status}</Badge>
										) : null}
									</div>
								</TableCell>
								<TableCell>{locationLabels[finding.location]}</TableCell>
								<TableCell>
									<span className="block whitespace-normal max-inline-64">{finding.text}</span>
								</TableCell>
								<TableCell>
									<span className="block font-mono text-xs break-all whitespace-normal max-inline-80">
										{finding.href}
									</span>
								</TableCell>
								<TableCell>
									<span className="block font-mono text-xs break-all whitespace-normal max-inline-80">
										{finding.suggestion}
									</span>
								</TableCell>
							</TableRow>
						);
					}}
				</TableBody>
			</Table>

			{totalItems > perPage ? (
				<Paginate
					page={page}
					perPage={perPage}
					setPage={setPage}
					total={totalPages}
					totalItems={totalItems}
				/>
			) : null}
		</Fragment>
	);
}
