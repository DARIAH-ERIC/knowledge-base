import type { NextRequest } from "next/server";

import { adminListSorts } from "@/lib/admin-list-sorts";
import {
	getOrganisationalUnitReferences,
	getProjectReferences,
	resolveReference,
	toExportDuration,
} from "@/lib/data/list-exports";
import { getProjectPartnersForAdmin } from "@/lib/data/project-partners";
import { createListExportResponse, maxListExportRows } from "@/lib/server/list-export";

export function GET(request: NextRequest): Promise<Response> {
	return createListExportResponse(request, {
		...adminListSorts.projectPartners,
		filename: "project-partners",
		async load(user, query) {
			const result = await getProjectPartnersForAdmin(user, {
				...query,
				limit: maxListExportRows,
				offset: 0,
			});
			const [projects, units] = await Promise.all([
				getProjectReferences(result.data.map((row) => row.projectId)),
				getOrganisationalUnitReferences(result.data.map((row) => row.unitDocumentId)),
			]);

			return {
				total: result.total,
				data: result.data.map((row) => {
					return {
						id: row.id,
						project: resolveReference(projects, row.projectId),
						role: row.roleType,
						organisationalUnit: resolveReference(units, row.unitDocumentId),
						duration:
							row.durationStart != null || row.durationEnd != null
								? toExportDuration({ start: row.durationStart, end: row.durationEnd })
								: null,
					};
				}),
			};
		},
	});
}
