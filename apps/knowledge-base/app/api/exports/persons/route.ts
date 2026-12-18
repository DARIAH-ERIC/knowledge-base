import type { NextRequest } from "next/server";

import { adminListSorts } from "@/lib/admin-list-sorts";
import { getPersonExportDetails, inListOrder } from "@/lib/data/list-exports";
import { getPersonsForAdmin } from "@/lib/data/persons";
import { createListExportResponse, maxListExportRows } from "@/lib/server/list-export";

export function GET(request: NextRequest): Promise<Response> {
	return createListExportResponse(request, {
		...adminListSorts.persons,
		filename: "persons",
		async load(user, query) {
			const result = await getPersonsForAdmin(user, {
				...query,
				limit: maxListExportRows,
				offset: 0,
			});
			const details = await getPersonExportDetails(result.data.map((row) => row.documentId));

			return {
				total: result.total,
				data: inListOrder(result.data, details, (row) => row.documentId),
			};
		},
	});
}
