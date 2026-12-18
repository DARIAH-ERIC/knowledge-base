import type { NextRequest } from "next/server";

import { getEricForAdmin } from "@/lib/data/eric";
import { getOrganisationalUnitExportDetails, inListOrder } from "@/lib/data/list-exports";
import { createListExportResponse } from "@/lib/server/list-export";

/** The DARIAH ERIC screen lists a single unit, so this export takes no search or sort. */
export function GET(request: NextRequest): Promise<Response> {
	return createListExportResponse(request, {
		defaultSort: "name",
		validSorts: ["name"],
		filename: "dariah-eric",
		async load(user) {
			const eric = await getEricForAdmin(user);
			const rows = eric != null ? [eric] : [];
			const details = await getOrganisationalUnitExportDetails(rows.map((row) => row.documentId));

			return { total: rows.length, data: inListOrder(rows, details, (row) => row.documentId) };
		},
	});
}
