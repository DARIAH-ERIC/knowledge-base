import { type IncomingMessage, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";

export interface TestRequest {
	method: string;
	path: string;
	searchParams: URLSearchParams;
	body: string;
}

export interface TestResponse {
	status?: number;
	/** Strings are sent as they are, like the lines of an import, and everything else as JSON. */
	body: unknown;
}

export interface TestServer extends AsyncDisposable {
	node: { host: string; port: number; protocol: "http" };
	requests: Array<TestRequest>;
}

async function readBody(request: IncomingMessage): Promise<string> {
	const chunks: Array<Buffer> = [];

	for await (const chunk of request) {
		chunks.push(chunk as Buffer);
	}

	return Buffer.concat(chunks).toString("utf-8");
}

/** A local http server in place of typesense, so tests cover what is actually sent. */
export async function createTestServer(
	handler: (request: TestRequest, index: number) => TestResponse,
): Promise<TestServer> {
	const requests: Array<TestRequest> = [];

	async function respond(incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> {
		const body = await readBody(incoming);
		const url = new URL(incoming.url!, "http://localhost");
		const request = {
			method: incoming.method!,
			path: url.pathname,
			searchParams: url.searchParams,
			body,
		};
		const response = handler(request, requests.push(request) - 1);
		const isText = typeof response.body === "string";

		outgoing.writeHead(response.status ?? 200, {
			"content-type": isText ? "text/plain" : "application/json",
			connection: "close",
		});
		outgoing.end(isText ? response.body : JSON.stringify(response.body));
	}

	const server = createServer((incoming, outgoing) => {
		void respond(incoming, outgoing);
	});

	await new Promise<void>((resolve) => {
		server.listen(0, "127.0.0.1", resolve);
	});

	return {
		node: { host: "127.0.0.1", port: (server.address() as AddressInfo).port, protocol: "http" },
		requests,
		async [Symbol.asyncDispose]() {
			await new Promise((resolve) => {
				server.close(resolve);
			});
		},
	};
}
