import { type NextRequest, NextResponse } from "next/server";

import { getApiSession } from "@/lib/auth/session";
import { searchDashboard } from "@/lib/data/dashboard-search";
import { enforceApiGetRateLimit } from "@/lib/server/api-rate-limit";

export async function GET(request: NextRequest): Promise<NextResponse> {
	const rateLimitResponse = await enforceApiGetRateLimit();
	if (rateLimitResponse != null) {
		return rateLimitResponse;
	}

	const { session, user } = await getApiSession();

	if (session == null) {
		return new NextResponse(null, { status: 401 });
	}

	const { searchParams } = request.nextUrl;
	const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? 8), 1), 20);
	const query = searchParams.get("q")?.trim();

	if (query == null || query.length < 2) {
		return NextResponse.json({ items: [] });
	}

	return NextResponse.json({ items: await searchDashboard(user, { limit, query }) });
}
