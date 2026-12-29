import {
	HttpError,
	NetworkError,
	RequestError,
	TypesenseImportError,
} from "@acdh-oeaw/typesense-lib";

export interface SearchNode {
	host: string;
	port: number;
	protocol: "http" | "https";
}

export interface SearchConnectionParams {
	apiKey: string;
	/** Exactly one, because the client does not support clusters. */
	nodes: [SearchNode];
	/** The names of the collections on the server. */
	collections: {
		resources: string;
		website: string;
	};
}

export function createClientOptions(params: SearchConnectionParams): {
	apiKey: string;
	url: string;
} {
	const {
		apiKey,
		nodes: [{ host, port, protocol }],
	} = params;

	return { apiKey, url: `${protocol}://${host}:${String(port)}` };
}

const maxRetries = 3;
const retryDelay = 100;

/** A timeout is not retried, because a server which is that slow has probably received the request. */
function isRetryable(error: unknown): boolean {
	return error instanceof NetworkError || (error instanceof HttpError && error.status >= 500);
}

/**
 * The client only retries searches, so this retries the other requests, like while the server
 * restarts. Only for requests which can be repeated.
 *
 * @see {@link https://github.com/acdh-oeaw/typesense-lib/issues/39}
 */
export async function withRetries<T>(send: () => Promise<T>): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		try {
			return await send();
		} catch (error) {
			if (attempt >= maxRetries || !isRetryable(error)) {
				throw error;
			}

			await new Promise((resolve) => {
				setTimeout(resolve, retryDelay * 2 ** attempt);
			});
		}
	}
}

/**
 * The reason which typesense responds with, because the message of an `HttpError` only has the
 * status.
 *
 * @see {@link https://github.com/acdh-oeaw/typesense-lib/issues/31}
 */
function getReason(error: HttpError): string {
	try {
		const body = JSON.parse(error.body) as { message?: unknown } | null;

		if (typeof body?.message === "string") {
			return body.message;
		}
	} catch {
		/** Not a response of typesense, but of a proxy in front of it. */
	}

	return error.body;
}

/** The cause of an error, and a message which tells what went wrong. */
export function describeCause(cause: unknown): { cause: unknown; message?: string } {
	if (cause instanceof HttpError) {
		return { cause, message: `${String(cause.status)} ${getReason(cause)}`.trim() };
	}

	if (cause instanceof RequestError || cause instanceof TypesenseImportError) {
		return { cause, message: cause.message };
	}

	return { cause };
}
