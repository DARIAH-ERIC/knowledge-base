import { isPastDuration } from "@dariah-eric/database/duration";
import type * as schema from "@dariah-eric/database/schema";

import { type SQL, type SQLWrapper, type asc, sql } from "@/services/db/sql";

/**
 * Order a many-to-many social-media relation by its junction row.
 *
 * The junction's `position` is only in scope when drizzle does not wrap the relation in a subquery,
 * which it does when the relation also has a `RAW` filter (e.g. `activeSocialMedia`). Root queries
 * combining both have to opt out with `strategy: "basic"`.
 */
export const socialMediaByPosition = {
	orderBy(
		_table: typeof schema.socialMedia,
		operators: { asc: typeof asc; sql: typeof sql },
	): Array<ReturnType<typeof asc>> {
		return [operators.asc(operators.sql.identifier("position")), operators.asc(_table.id)];
	},
};

/** The account has not ended. Accounts without a duration never end. */
export function isActiveSocialMedia(duration: SQLWrapper): SQL {
	return sql`(${duration} IS NULL OR NOT ${isPastDuration(duration)})`;
}

/** Leave out social media accounts whose duration has ended. */
export const activeSocialMedia = {
	where: {
		RAW(t: typeof schema.socialMedia): SQL {
			return isActiveSocialMedia(t.duration);
		},
	},
};

export function mapSocialMedia<
	T extends {
		type: { type: string };
		duration: { start?: Date | null; end?: Date | null } | null;
	},
>(
	socialMedia: Array<T>,
): Array<
	Omit<T, "type" | "duration"> & {
		type: string;
		duration: { start: string | null; end: string | null } | null;
	}
> {
	return socialMedia.map((sm) => {
		return {
			...sm,
			type: sm.type.type,
			duration: sm.duration
				? {
						start: sm.duration.start?.toISOString() ?? null,
						end: sm.duration.end?.toISOString() ?? null,
					}
				: null,
		};
	});
}
