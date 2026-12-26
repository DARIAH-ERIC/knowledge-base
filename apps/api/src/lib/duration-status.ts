import { type SQL, type SQLWrapper, or, sql } from "@/services/db/sql";

type DurationStatus = "closed" | "open" | "upcoming";

/**
 * Filters by whether a date-picker duration is upcoming, open or closed right now.
 *
 * The end is stored as midnight utc at the start of the last day, and that day still counts, so a
 * duration only closes 24 hours after its stored end.
 */
export function buildDurationStatusFilter(
	duration: SQLWrapper,
	statuses: Array<DurationStatus>,
): SQL {
	const lower = sql`LOWER(${duration})`;
	const closesAt = sql`(DATE_TRUNC('day', UPPER(${duration}), 'UTC') + INTERVAL '24 hours')`;

	return or(
		...statuses.map((status) => {
			switch (status) {
				case "upcoming": {
					return sql`${lower} > NOW()::TIMESTAMPTZ`;
				}
				case "open": {
					return sql`(
						${lower} <= NOW()::TIMESTAMPTZ
						AND (UPPER(${duration}) IS NULL OR ${closesAt} > NOW()::TIMESTAMPTZ)
					)`;
				}
				case "closed": {
					return sql`${closesAt} <= NOW()::TIMESTAMPTZ`;
				}
			}
		}),
	)!;
}
