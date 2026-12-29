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

interface SearchClientOptions {
	apiKey: string;
	url: string;
	attemptTimeout: number;
	retries: number;
}

export function createClientOptions(params: SearchConnectionParams): SearchClientOptions {
	const {
		apiKey,
		nodes: [{ host, port, protocol }],
	} = params;

	return {
		apiKey,
		url: `${protocol}://${host}:${String(port)}`,
		attemptTimeout: 5000,
		retries: 3,
	};
}
