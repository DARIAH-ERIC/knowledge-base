/** `mailto:` or `https:`, but not a name with a port, like `example.com:8080`. */
const scheme = /^[a-z][\d+.a-z-]*:(?!\d+(?:[#/?]|$))/i;
const emailAddress = /^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/;
/** A domain name with an optional port, followed by nothing or by a path, query or fragment. */
const domainName = /^(?:[\p{L}\d](?:[\p{L}\d-]*[\p{L}\d])?\.)+\p{L}{2,}(?::\d+)?(?:[#/?]|$)/u;

/**
 * The `href` for an address as an author types it. A browser reads "www.example.com" as a page
 * below the current one, so an address which starts with a domain name gets a scheme, and an email
 * address becomes a `mailto:` link. Everything else, for example "/about" or "#contact", is kept.
 */
export function normalizeLinkHref(value: string): string {
	const href = value.trim();

	if (scheme.test(href)) {
		return href;
	}
	if (emailAddress.test(href)) {
		return `mailto:${href}`;
	}
	if (domainName.test(href)) {
		return `https://${href}`;
	}

	return href;
}
