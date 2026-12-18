import type { NextRequest } from "next/server";

import { adminListSorts } from "@/lib/admin-list-sorts";
import { getServiceExportDetails, inListOrder } from "@/lib/data/list-exports";
import { getServicesForAdmin } from "@/lib/data/services";
import { createListExportResponse, maxListExportRows } from "@/lib/server/list-export";

export function GET(request: NextRequest): Promise<Response> {
	return createListExportResponse(request, {
		...adminListSorts.internalServices,
		filename: "internal-services",
		async load(user, query) {
			const result = await getServicesForAdmin(user, {
				...query,
				type: "internal",
				limit: maxListExportRows,
				offset: 0,
			});
			const details = await getServiceExportDetails(result.data.map((row) => row.id));

			return {
				total: result.total,
				data: inListOrder(result.data, details, (row) => row.id),
			};
		},
	});
}
