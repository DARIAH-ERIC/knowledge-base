import * as v from "valibot";

/** The address of an account, which is published as a link and so has to be a web address. */
export const SocialMediaUrlSchema = v.pipe(
	v.string(),
	v.trim(),
	v.nonEmpty(),
	v.url(),
	v.check((url) => /^https?:\/\//i.test(url), "The URL must start with http:// or https://."),
);
