import type { NextRequest } from "next/server";

import { adminListSorts } from "@/lib/admin-list-sorts";
import { getOrganisationalUnitExportDetails, inListOrder } from "@/lib/data/list-exports";
import { getNationalConsortiaForAdmin } from "@/lib/data/national-consortia";
import { createListExportResponse, maxListExportRows } from "@/lib/server/list-export";

export function GET(request: NextRequest): Promise<Response> {
	return createListExportResponse(request, {
		...adminListSorts.nationalConsortia,
		filename: "national-consortia",
		async load(user, query) {
			const result = await getNationalConsortiaForAdmin(user, {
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
						return { countryName: row.countryName };
					},
				),
			};
		},
	});
}
