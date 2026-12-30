"use client";

import type * as schema from "@dariah-eric/database/schema";
import type { ReactNode } from "react";

import { ReportingCampaignForm } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_components/reporting-campaign-form";
import { updateReportingCampaignAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/reporting-campaigns/_lib/update-reporting-campaign.action";

interface ReportingCampaignEditFormProps {
	campaign: Pick<schema.ReportingCampaign, "id" | "status" | "year">;
}

export function ReportingCampaignEditForm(
	props: Readonly<ReportingCampaignEditFormProps>,
): ReactNode {
	const { campaign } = props;

	return (
		<ReportingCampaignForm
			campaign={campaign}
			formAction={updateReportingCampaignAction}
			isReadOnly={campaign.status !== "draft"}
		/>
	);
}
