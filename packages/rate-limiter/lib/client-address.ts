import { env } from "../config/env.config";

/**
 * The address of the client, which requests are counted for, from an `x-forwarded-for` header.
 *
 * Each proxy appends the address it received the request from, so the entry `trustedProxyCount`
 * from the end was added by the outermost trusted proxy. Entries before it can be chosen by the
 * client, who could otherwise avoid a limit, or use up the limit of someone else.
 *
 * With fewer entries than trusted proxies the first one is used, because callers do not limit
 * requests without an address.
 */
export function getClientAddress(
	forwardedFor: string | null | undefined,
	trustedProxyCount = env.TRUSTED_PROXY_COUNT,
): string | null {
	if (forwardedFor == null) {
		return null;
	}

	const entries = forwardedFor.split(",");
	const address = entries[Math.max(entries.length - trustedProxyCount, 0)]?.trim();

	return address != null && address !== "" ? address : null;
}
