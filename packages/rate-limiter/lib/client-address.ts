/**
 * The address of the client, which requests are counted for, from an `x-forwarded-for` header.
 *
 * The header lists every proxy a request passed through after the client, so counting by the whole
 * list would count the same client separately for every route a request can take.
 */
export function getClientAddress(forwardedFor: string | null | undefined): string | null {
	const address = forwardedFor?.split(",")[0]?.trim();

	return address != null && address !== "" ? address : null;
}
