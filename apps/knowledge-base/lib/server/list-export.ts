import type { User } from "@dariah-eric/auth";
import type { NextRequest } from "next/server";

import { getCurrentSession } from "@/lib/auth/session";
import { enforceApiGetRateLimit } from "@/lib/server/api-rate-limit";
import {
	type ListSortDirection,
	getListSearchParams,
	getListSortSearchParams,
} from "@/lib/server/list-search-params";

/**
 * Upper bound on the rows one export loads. Every admin list is well below this; the bound only
 * keeps a runaway table from producing an unbounded response. When it is hit the payload says so in
 * `truncated` rather than silently dropping rows.
 */
export const maxListExportRows = 50_000;

export interface ListExportQuery<TSort extends string> {
	dir: ListSortDirection;
	q: string;
	sort: TSort;
}

export interface ListExportResult {
	data: ReadonlyArray<unknown>;
	total: number;
}

interface CreateListExportResponseParams<TSort extends string> {
	defaultDir?: ListSortDirection;
	defaultSort: TSort;
	/** Base of the downloaded file name, e.g. `internal-services`. */
	filename: string;
	load: (user: User, query: ListExportQuery<TSort>) => Promise<ListExportResult>;
	validSorts: ReadonlyArray<TSort>;
}

/**
 * Serves an admin list screen as a JSON download. Search and sort are read from the same `q`,
 * `sort` and `dir` search params the list screen uses, validated the same way, so the export holds
 * exactly the rows the screen lists, in the same order, across all of its pages.
 */
export async function createListExportResponse<TSort extends string>(
	request: NextRequest,
	params: Readonly<CreateListExportResponseParams<TSort>>,
): Promise<Response> {
	const { defaultDir = "asc", defaultSort, filename, load, validSorts } = params;

	const rateLimitResponse = await enforceApiGetRateLimit();
	if (rateLimitResponse != null) {
		return rateLimitResponse;
	}

	const { session, user } = await getCurrentSession();

	if (session == null) {
		return new Response(null, { status: 401 });
	}

	if (user.role !== "admin") {
		return new Response(null, { status: 403 });
	}

	const rawSearchParams = Object.fromEntries(request.nextUrl.searchParams);
	const { q } = getListSearchParams(rawSearchParams);
	const { dir, sort } = getListSortSearchParams(rawSearchParams, {
		defaultDir,
		defaultSort,
		validSorts,
	});

	const result = await load(user, { dir, q, sort });
	const generatedAt = new Date();

	const payload = {
		generatedAt: generatedAt.toISOString(),
		query: { q, sort, dir },
		total: result.total,
		truncated: result.data.length < result.total,
		data: result.data,
	};

	const date = generatedAt.toISOString().slice(0, 10);

	return new Response(JSON.stringify(payload, null, 2), {
		headers: {
			"Cache-Control": "no-store",
			"Content-Disposition": `attachment; filename="${filename}-${date}.json"`,
			"Content-Type": "application/json; charset=utf-8",
		},
	});
}
