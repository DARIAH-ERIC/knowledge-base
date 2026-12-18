import type { NextRequest } from "next/server";

import { adminListSorts } from "@/lib/admin-list-sorts";
import { getInstitutionsForAdmin } from "@/lib/data/institutions";
import { getOrganisationalUnitExportDetails, inListOrder } from "@/lib/data/list-exports";
import { createListExportResponse, maxListExportRows } from "@/lib/server/list-export";

export function GET(request: NextRequest): Promise<Response> {
	return createListExportResponse(request, {
		...adminListSorts.institutions,
		filename: "institutions",
		async load(user, query) {
			const result = await getInstitutionsForAdmin(user, {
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
						return { countryName: row.countryName, ericRelationStatuses: row.ericRelationStatuses };
					},
				),
			};
		},
	});
}
