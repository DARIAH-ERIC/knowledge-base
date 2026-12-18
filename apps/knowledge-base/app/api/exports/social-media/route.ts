import type { NextRequest } from "next/server";

import { adminListSorts } from "@/lib/admin-list-sorts";
import { getSocialMediaExportDetails, inListOrder } from "@/lib/data/list-exports";
import { getSocialMediaForAdmin } from "@/lib/data/social-media";
import { createListExportResponse, maxListExportRows } from "@/lib/server/list-export";

export function GET(request: NextRequest): Promise<Response> {
	return createListExportResponse(request, {
		...adminListSorts.socialMedia,
		filename: "social-media",
		async load(user, query) {
			const result = await getSocialMediaForAdmin(user, {
				...query,
				limit: maxListExportRows,
				offset: 0,
			});
			const details = await getSocialMediaExportDetails(result.data.map((row) => row.id));

			return {
				total: result.total,
				data: inListOrder(result.data, details, (row) => row.id),
			};
		},
	});
}
