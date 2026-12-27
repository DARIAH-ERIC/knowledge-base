import { isCurrentDuration, isPastDuration } from "@dariah-eric/database/duration";

import { type SQL, type SQLWrapper, or, sql } from "@/services/db/sql";

type DurationStatus = "closed" | "open" | "upcoming";

/** Filters by whether a duration is upcoming, open or closed today. */
export function buildDurationStatusFilter(
	duration: SQLWrapper,
	statuses: Array<DurationStatus>,
): SQL {
	return or(
		...statuses.map((status) => {
			switch (status) {
				case "upcoming": {
					return sql`LOWER(${duration}) > NOW()`;
				}
				case "open": {
					return isCurrentDuration(duration);
				}
				case "closed": {
					return isPastDuration(duration);
				}
			}
		}),
	)!;
}
