import type { NextRequest } from "next/server";

import { adminListSorts } from "@/lib/admin-list-sorts";
import { getContributionsForAdmin } from "@/lib/data/contributions";
import {
	getOrganisationalUnitReferences,
	getPersonReferences,
	resolveReference,
	toExportDuration,
} from "@/lib/data/list-exports";
import { createListExportResponse, maxListExportRows } from "@/lib/server/list-export";

export function GET(request: NextRequest): Promise<Response> {
	return createListExportResponse(request, {
		...adminListSorts.personRelations,
		filename: "person-relations",
		async load(user, query) {
			const result = await getContributionsForAdmin(user, {
				...query,
				limit: maxListExportRows,
				offset: 0,
			});
			const [persons, units] = await Promise.all([
				getPersonReferences(result.data.map((row) => row.personDocumentId)),
				getOrganisationalUnitReferences(result.data.map((row) => row.organisationalUnitDocumentId)),
			]);

			return {
				total: result.total,
				data: result.data.map((row) => {
					return {
						id: row.id,
						person: resolveReference(persons, row.personDocumentId),
						role: row.roleType,
						organisationalUnit: resolveReference(units, row.organisationalUnitDocumentId),
						duration: toExportDuration({ start: row.durationStart, end: row.durationEnd }),
						description: row.description,
					};
				}),
			};
		},
	});
}
