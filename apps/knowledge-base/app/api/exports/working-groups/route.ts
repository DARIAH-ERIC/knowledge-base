import type { NextRequest } from "next/server";

import { adminListSorts } from "@/lib/admin-list-sorts";
import { getOrganisationalUnitExportDetails, inListOrder } from "@/lib/data/list-exports";
import { getWorkingGroupsForAdmin } from "@/lib/data/working-groups";
import { createListExportResponse, maxListExportRows } from "@/lib/server/list-export";

export function GET(request: NextRequest): Promise<Response> {
	return createListExportResponse(request, {
		...adminListSorts.workingGroups,
		filename: "working-groups",
		async load(user, query) {
			const result = await getWorkingGroupsForAdmin(user, {
				...query,
				limit: maxListExportRows,
				offset: 0,
			});
			const details = await getOrganisationalUnitExportDetails(
				result.data.map((row) => row.documentId),
			);

			return {
				total: result.total,
				data: inListOrder(
					result.data,
					details,
					(row) => row.documentId,
					(row) => {
						return { durationFrom: row.durationFrom, durationUntil: row.durationUntil };
					},
				),
			};
		},
	});
}
