import * as v from "valibot";

/** Four groups of four digits, the last of which is a check digit and may be `X`. */
const orcidPattern =
	/^(?:(?:https?:\/\/)?(?:www\.)?orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dx])\/?$/i;

/** A `0`, six crockford-base32 characters, then two check digits. */
const rorPattern = /^(?:(?:https?:\/\/)?(?:www\.)?ror\.org\/)?(0[a-hjkmnp-z0-9]{6}\d{2})\/?$/i;

export function isOrcid(value: string): boolean {
	return orcidPattern.test(value.trim());
}

export function isRor(value: string): boolean {
	return rorPattern.test(value.trim());
}

/** Accepts an ORCID as bare id or as url, and returns the url. */
export const OrcidInputSchema = v.pipe(
	v.string(),
	v.trim(),
	v.regex(orcidPattern, "Enter a valid ORCID, for example 0000-0002-1825-0097."),
	v.transform((value) => `https://orcid.org/${orcidPattern.exec(value)![1]!.toUpperCase()}`),
);

/** Accepts a ROR as bare id or as url, and returns the url. */
export const RorInputSchema = v.pipe(
	v.string(),
	v.trim(),
	v.regex(rorPattern, "Enter a valid ROR, for example 03prydq77."),
	v.transform((value) => `https://ror.org/${rorPattern.exec(value)![1]!.toLowerCase()}`),
);
