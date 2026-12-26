import type { Metadata, ResolvingMetadata } from "next";
import { getExtracted } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { EventDetails } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/events/_components/event-details";
import { discardEventDraftAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/events/_lib/discard-event-draft.action";
import { publishEventAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/events/_lib/publish-event.action";
import { assertAuthenticated } from "@/lib/auth/session";
import { getEventDetailsForAdmin } from "@/lib/data/events";
import { createMetadata } from "@/lib/server/create-metadata";

interface DashboardWebsiteEventDetailsPageProps extends PageProps<"/[locale]/dashboard/website/events/[slug]/details"> {}

export async function generateMetadata(
	_props: Readonly<DashboardWebsiteEventDetailsPageProps>,
	resolvingMetadata: ResolvingMetadata,
): Promise<Metadata> {
	const t = await getExtracted();

	const metadata: Metadata = await createMetadata(resolvingMetadata, {
		title: t("Website dashboard - Event details"),
	});

	return metadata;
}

export default async function DashboardWebsiteEventDetailsPage(
	props: Readonly<DashboardWebsiteEventDetailsPageProps>,
): Promise<ReactNode> {
	const { params, searchParams } = props;
	const [{ slug }, { version }, { user }] = await Promise.all([
		params,
		searchParams,
		assertAuthenticated(),
	]);

	const data = await getEventDetailsForAdmin(user, { slug, version });

	if (data == null) {
		notFound();
	}

	const {
		documentId,
		hasDraftChanges,
		isPublished,
		selectedVersion,
		event,
		contentBlocks,
		selectedRelatedEntities,
		selectedRelatedResources,
	} = data;

	return (
		<EventDetails
			selectedRelatedEntities={selectedRelatedEntities}
			selectedRelatedResources={selectedRelatedResources}
			contentBlocks={contentBlocks}
			discardDraftAction={discardEventDraftAction}
			documentId={documentId}
			event={event}
			hasDraft={hasDraftChanges}
			isPublished={isPublished}
			publishAction={publishEventAction}
			selectedVersion={selectedVersion}
		/>
	);
}
