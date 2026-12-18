import type { NextRequest } from "next/server";

import { adminListSorts } from "@/lib/admin-list-sorts";
import { getGovernanceBodiesForAdmin } from "@/lib/data/governance-bodies";
import { getOrganisationalUnitExportDetails, inListOrder } from "@/lib/data/list-exports";
import { createListExportResponse, maxListExportRows } from "@/lib/server/list-export";

export function GET(request: NextRequest): Promise<Response> {
	return createListExportResponse(request, {
		...adminListSorts.governanceBodies,
		filename: "governance-bodies",
		async load(user, query) {
			const result = await getGovernanceBodiesForAdmin(user, {
				...query,
				limit: maxListExportRows,
				offset: 0,
			});
			const details = await getOrganisationalUnitExportDetails(
				result.data.map((row) => row.documentId),
			);

			return {
				total: result.total,
				data: inListOrder(result.data, details, (row) => row.documentId),
			};
		},
	});
}
