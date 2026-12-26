import { type SQL, type SQLWrapper, sql } from "drizzle-orm";

/**
 * Date pickers store the end of a duration as midnight utc at the start of its last day. That day
 * still counts, so durations are compared with the whole of today rather than with this instant.
 */
const startOfToday = sql`DATE_TRUNC('day', NOW(), 'UTC')`;

/** The duration has started, and its last day is not over yet. */
export function isCurrentDuration(duration: SQLWrapper): SQL {
	return sql`(${duration} && TSTZRANGE(${startOfToday}, NOW(), '[]'))`;
}

/** The last day of the duration is over. Never true together with {@link isCurrentDuration}. */
export function isPastDuration(duration: SQLWrapper): SQL {
	return sql`(${duration} << TSTZRANGE(${startOfToday}, NULL))`;
}
