import type { NextRequest } from "next/server";

import { adminListSorts } from "@/lib/admin-list-sorts";
import { getProjectExportDetails, inListOrder } from "@/lib/data/list-exports";
import { getProjectsForAdmin } from "@/lib/data/projects";
import { createListExportResponse, maxListExportRows } from "@/lib/server/list-export";

export function GET(request: NextRequest): Promise<Response> {
	return createListExportResponse(request, {
		...adminListSorts.projects,
		filename: "projects",
		async load(user, query) {
			const result = await getProjectsForAdmin(user, {
				...query,
				limit: maxListExportRows,
				offset: 0,
			});
			const details = await getProjectExportDetails(result.data.map((row) => row.documentId));

			return {
				total: result.total,
				data: inListOrder(result.data, details, (row) => row.documentId),
			};
		},
	});
}
