import { type AddressInfo, type Server, type Socket, createServer } from "node:net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { env as Env } from "@/config/env.config";

/** The first byte of a tls handshake, which plain smtp never starts with. */
const tlsHandshake = 0x16;

interface SmtpServer {
	port: number;
	/** Commands received, without the content of the message. */
	commands: Array<string>;
	/** Whether a client started the connection with a tls handshake. */
	hasTlsHandshake: () => boolean;
	close: () => Promise<void>;
}

/** A minimal smtp server, which accepts every message and every login. */
async function startSmtpServer(): Promise<SmtpServer> {
	const commands: Array<string> = [];
	const sockets = new Set<Socket>();
	let isTls = false;

	const server: Server = createServer((socket) => {
		let isMessage = false;
		let rest = "";

		sockets.add(socket);
		socket.on("error", () => {
			/** The client may hang up at any time. */
		});
		/**
		 * A tls client speaks first. Greeting it right away would make it hang up, possibly before its
		 * handshake has been read.
		 */
		setTimeout(() => {
			if (!socket.destroyed) {
				socket.write("220 test\r\n");
			}
		}, 100);
		socket.on("data", (chunk: Buffer) => {
			if (chunk[0] === tlsHandshake) {
				isTls = true;
				socket.destroy();
				return;
			}

			const lines = (rest + chunk.toString("utf-8")).split("\r\n");
			rest = lines.pop() ?? "";

			for (const line of lines) {
				if (isMessage) {
					if (line === ".") {
						isMessage = false;
						socket.write("250 ok\r\n");
					}
					continue;
				}

				commands.push(line);

				if (line.startsWith("EHLO")) {
					socket.write("250-test\r\n250 AUTH PLAIN\r\n");
				} else if (line.startsWith("AUTH")) {
					socket.write("235 ok\r\n");
				} else if (line === "DATA") {
					isMessage = true;
					socket.write("354 go ahead\r\n");
				} else {
					socket.write("250 ok\r\n");
				}
			}
		});
	});

	await new Promise<void>((resolve) => {
		server.listen(0, "127.0.0.1", resolve);
	});

	return {
		port: (server.address() as AddressInfo).port,
		commands,
		hasTlsHandshake: () => isTls,
		async close() {
			for (const socket of sockets) {
				socket.destroy();
			}
			await new Promise((resolve) => {
				server.close(resolve);
			});
		},
	};
}

describe("email settings", () => {
	let server: SmtpServer;

	beforeEach(async () => {
		vi.resetModules();
		server = await startSmtpServer();
	});

	afterEach(async () => {
		vi.doUnmock("@/config/env.config");
		await server.close();
	});

	async function sendEmail(settings: Partial<typeof Env>) {
		vi.doMock("@/config/env.config", () => {
			return {
				env: {
					EMAIL_ADDRESS: "sender@example.com",
					EMAIL_SMTP_PORT: server.port,
					EMAIL_SMTP_SERVER: "127.0.0.1",
					EMAIL_SSL_CONNECTION: "disabled",
					REPORTING_EMAIL_ADDRESS: "reporting@example.com",
					...settings,
				},
			};
		});

		const { email } = await import("@/lib/email");

		return email.sendEmail({
			from: "sender@example.com",
			to: "recipient@example.com",
			subject: "Subject",
			text: "Text",
		});
	}

	it("signs in to the smtp server with the configured username and password", async () => {
		const result = await sendEmail({
			EMAIL_SMTP_USERNAME: "username",
			EMAIL_SMTP_PASSWORD: "password",
		});

		expect(result.isOk()).toBe(true);
		const credentials = Buffer.from("\0username\0password").toString("base64");
		expect(server.commands).toContain(`AUTH PLAIN ${credentials}`);
	});

	it("encrypts the connection from the start when ssl is enabled", async () => {
		await sendEmail({ EMAIL_SSL_CONNECTION: "enabled" });

		expect(server.hasTlsHandshake()).toBe(true);
	});

	it("sends without login and ssl when neither is configured", async () => {
		const result = await sendEmail({});

		expect(result.isOk()).toBe(true);
		expect(server.commands.some((command) => command.startsWith("AUTH"))).toBe(false);
		expect(server.hasTlsHandshake()).toBe(false);
	});
});
