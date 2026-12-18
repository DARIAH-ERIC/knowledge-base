import type { NextRequest } from "next/server";

import { adminListSorts } from "@/lib/admin-list-sorts";
import { getInstitutionRelationsForAdmin } from "@/lib/data/institution-relations";
import {
	getOrganisationalUnitReferences,
	resolveReference,
	toExportDuration,
} from "@/lib/data/list-exports";
import { createListExportResponse, maxListExportRows } from "@/lib/server/list-export";

export function GET(request: NextRequest): Promise<Response> {
	return createListExportResponse(request, {
		...adminListSorts.institutionRelations,
		filename: "institution-relations",
		async load(user, query) {
			const result = await getInstitutionRelationsForAdmin(user, {
				...query,
				limit: maxListExportRows,
				offset: 0,
			});
			const units = await getOrganisationalUnitReferences(
				result.data.flatMap((row) => [row.institutionDocumentId, row.relatedUnitDocumentId]),
			);

			return {
				total: result.total,
				data: result.data.map((row) => {
					return {
						id: row.id,
						source: resolveReference(units, row.institutionDocumentId),
						relation: row.statusType,
						target: resolveReference(units, row.relatedUnitDocumentId),
						duration: toExportDuration({ start: row.durationStart, end: row.durationEnd }),
						description: row.description,
					};
				}),
			};
		},
	});
}
