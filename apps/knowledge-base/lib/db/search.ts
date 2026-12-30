import { type SQL, type SQLWrapper, and, or, sql } from "@/lib/db/sql";

export function unaccentIlike(value: SQLWrapper, pattern: string): SQL<boolean> {
	return sql`unaccent(${value}) ILIKE unaccent(${pattern})`;
}

/**
 * Strip accents and case. Always done by the database, for the searched value as well as for the
 * search terms, so that both sides end up the same: `unaccent` also maps letters like "ł", "ø" and
 * "ß", which unicode normalization in javascript leaves alone.
 *
 * Like {@link unaccentIlike}, the resulting expression is not sargable (a wrapped column can't use a
 * b-tree index), which is fine for the small, scan-friendly lookup-picker queries this powers.
 */
function normalized(value: SQL | SQLWrapper): SQL<string> {
	return sql`lower(unaccent(${value}))`;
}

/**
 * Whether {@link value} contains {@link term}, regardless of accents and case. "&" in the value is
 * read as "and", so "R and D" matches a stored "R&D". {@link term} is expected to come from
 * {@link splitSearchTerms}, so it has no LIKE metacharacters to escape. The subquery makes the
 * database normalize the term once, and not for every row.
 */
function includesTerm(value: SQLWrapper, term: string): SQL<boolean> {
	return sql`${normalized(sql`replace(${value}, '&', ' and ')`)} LIKE (SELECT '%' || ${normalized(sql`${term}::text`)} || '%')`;
}

/**
 * Split a raw query into search terms on any run of characters which are not letters, their accents
 * or numbers (so commas, hyphens, ampersands, and slashes all act as separators). Empty terms are
 * dropped.
 */
export function splitSearchTerms(query: string): Array<string> {
	return query.split(/[^\p{L}\p{M}\p{N}]+/u).filter((term) => term !== "");
}

/**
 * Build a tokenized, punctuation-insensitive `WHERE` predicate: split {@link query} into terms and
 * require every term to match at least one of the given {@link columns} (AND across terms, OR across
 * columns). Matching is via {@link includesTerm}, so separators and "&"/"and" differences between
 * the query and the stored value don't matter, and term order is irrelevant.
 *
 * Returns `undefined` when the query is empty (or all punctuation), so callers can drop it straight
 * into an `and(...)` where an absent search means "no filter".
 */
export function matchesAllTerms(
	query: string | null | undefined,
	...columns: [SQLWrapper, ...Array<SQLWrapper>]
): SQL | undefined {
	const terms = query != null ? splitSearchTerms(query) : [];
	if (terms.length === 0) {
		return undefined;
	}
	return and(...terms.map((term) => or(...columns.map((column) => includesTerm(column, term)))));
}
