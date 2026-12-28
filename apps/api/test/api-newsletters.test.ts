import { HttpError } from "@dariah-eric/request/errors";
import { Result } from "better-result";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getNewsletters, subscribeToNewsletter } from "@/routes/newsletters/service";
import { env } from "~/config/env.config";
import { createTestClient } from "~/test/lib/create-test-client";

const { mailchimp } = vi.hoisted(() => {
	return {
		mailchimp: {
			get: vi.fn(),
			subscribe: vi.fn(),
		},
	};
});

vi.mock("@/services/mailchimp", () => {
	return { mailchimp };
});

describe("newsletters", () => {
	const headers = { "x-api-access-token": env.API_ACCESS_TOKEN ?? "" };

	beforeEach(() => {
		vi.clearAllMocks();
	});

	describe("GET /api/newsletters", () => {
		it("should return newsletter campaigns with a fallback title when subject line is missing", async () => {
			mailchimp.get.mockResolvedValue(
				Result.ok({
					data: {
						campaigns: [
							{
								id: "campaign-id",
								archive_url: "https://example.com/newsletter",
								send_time: undefined,
								settings: {
									subject_line: undefined,
									title: "Newsletter title",
								},
								status: "sent",
							},
						],
						total_items: 1,
					},
					headers: new Headers(),
				}),
			);

			const client = createTestClient(undefined as never);

			const response = await client.newsletters.$get({
				query: {
					limit: "10",
					offset: "0",
				},
			});

			expect(response.status).toBe(200);
			expect(mailchimp.get).toHaveBeenCalledWith({ count: 10, offset: 0, status: "sent" });
			await expect(response.json()).resolves.toEqual({
				data: [
					{
						id: "campaign-id",
						subject_line: "Newsletter title",
						send_time: null,
						archive_url: "https://example.com/newsletter",
						status: "sent",
					},
				],
				limit: 10,
				offset: 0,
				total: 1,
			});
		});

		it("should filter newsletter campaigns by send year", async () => {
			mailchimp.get.mockResolvedValue(
				Result.ok({
					data: {
						campaigns: [
							{
								id: "campaign-id",
								archive_url: "https://example.com/newsletter",
								send_time: "2024-05-10T12:00:00+00:00",
								settings: {
									subject_line: "Newsletter subject",
									title: "Newsletter title",
								},
								status: "sent",
							},
						],
						total_items: 1,
					},
					headers: new Headers(),
				}),
			);

			const client = createTestClient(undefined as never);

			const response = await client.newsletters.$get({
				query: {
					limit: "10",
					offset: "0",
					year: "2024",
				},
			});

			expect(response.status).toBe(200);
			expect(mailchimp.get).toHaveBeenCalledWith({
				count: 10,
				offset: 0,
				status: "sent",
				sinceSendTime: "2024-01-01T00:00:00+00:00",
				beforeSendTime: "2025-01-01T00:00:00+00:00",
			});
			await expect(response.json()).resolves.toEqual({
				data: [
					{
						id: "campaign-id",
						subject_line: "Newsletter subject",
						send_time: "2024-05-10T12:00:00+00:00",
						archive_url: "https://example.com/newsletter",
						status: "sent",
					},
				],
				limit: 10,
				offset: 0,
				total: 1,
			});
		});

		it("should reject invalid newsletter year filters", async () => {
			const client = createTestClient(undefined as never);

			const response = await client.newsletters.$get({
				query: {
					limit: "10",
					offset: "0",
					year: "1899",
				},
			});

			expect(response.status).toBe(400);
			expect(mailchimp.get).not.toHaveBeenCalled();
		});
	});

	/** Each test uses its own `offset`, because the cache is shared. */
	describe("newsletters cache", () => {
		const success = Result.ok({
			data: { campaigns: [], total_items: 1 },
			headers: new Headers(),
		});
		const failure = Result.err(new Error("getaddrinfo EAI_AGAIN"));

		beforeEach(() => {
			vi.useFakeTimers({ toFake: ["Date"] });
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		it("should reuse a response for five minutes", async () => {
			mailchimp.get.mockResolvedValue(success);

			await getNewsletters({ offset: 100 });
			await getNewsletters({ offset: 100 });
			expect(mailchimp.get).toHaveBeenCalledTimes(1);

			vi.advanceTimersByTime(1000 * 60 * 5);

			await getNewsletters({ offset: 100 });
			expect(mailchimp.get).toHaveBeenCalledTimes(2);
		});

		it("should fall back to the last response when mailchimp is unavailable", async () => {
			const logger = { error: vi.fn() };

			mailchimp.get.mockResolvedValueOnce(success);
			const expected = await getNewsletters({ offset: 200, logger });

			vi.advanceTimersByTime(1000 * 60 * 5);
			mailchimp.get.mockResolvedValue(failure);

			await expect(getNewsletters({ offset: 200, logger })).resolves.toEqual(expected);
			await expect(getNewsletters({ offset: 200, logger })).resolves.toEqual(expected);
			expect(mailchimp.get).toHaveBeenCalledTimes(2);
			expect(logger.error).toHaveBeenCalledTimes(1);

			vi.advanceTimersByTime(1000 * 30);

			await getNewsletters({ offset: 200, logger });
			expect(mailchimp.get).toHaveBeenCalledTimes(3);
		});

		it("should not cache failures", async () => {
			mailchimp.get.mockResolvedValueOnce(failure);
			await expect(getNewsletters({ offset: 300 })).rejects.toThrow();

			mailchimp.get.mockResolvedValueOnce(success);
			await expect(getNewsletters({ offset: 300 })).resolves.toMatchObject({ total: 1 });
		});
	});

	describe("POST /api/newsletters/subscribe", () => {
		it("should limit requests of a client which sends different forwarded addresses", async () => {
			const client = createTestClient(undefined as never);

			async function request(address: string, index: number) {
				const response = await client.newsletters.subscribe.$post(
					{ json: { email: "test@example.com" } },
					{ headers: { "x-forwarded-for": `198.51.100.${String(index)}, ${address}` } },
				);

				return response.status as number;
			}

			for (let index = 0; index < 10; index += 1) {
				expect(await request("192.0.2.1", index)).toBe(401);
			}

			expect(await request("192.0.2.1", 10)).toBe(429);
			expect(await request("192.0.2.2", 10)).toBe(401);
		});

		it("should require the api access token header", async () => {
			const client = createTestClient(undefined as never);

			const response = await client.newsletters.subscribe.$post({
				json: {
					email: "test@example.com",
				},
			});

			expect(response.status).toBe(401);
			expect(mailchimp.subscribe).not.toHaveBeenCalled();
			await expect(response.json()).resolves.toEqual({
				message: "Unauthorized",
			});
		});

		it("should subscribe an email address", async () => {
			mailchimp.subscribe.mockResolvedValue(
				Result.ok({
					data: {
						email_address: "test@example.com",
					},
					headers: new Headers(),
				}),
			);

			const client = createTestClient(undefined as never);

			const response = await client.newsletters.subscribe.$post(
				{
					json: {
						email: "test@example.com",
					},
				},
				{ headers },
			);

			expect(response.status).toBe(201);
			expect(mailchimp.subscribe).toHaveBeenCalledWith({ email: "test@example.com" });
			await expect(response.json()).resolves.toEqual({
				email: "test@example.com",
			});
		});

		it("should reject invalid email addresses", async () => {
			const client = createTestClient(undefined as never);

			const response = await client.newsletters.subscribe.$post(
				{
					json: {
						email: "invalid-email",
					},
				},
				{ headers },
			);

			expect(response.status).toBe(400);
			expect(mailchimp.subscribe).not.toHaveBeenCalled();
		});

		it("should return a specific message when the email is already subscribed", async () => {
			mailchimp.subscribe.mockResolvedValue(
				Result.err(
					new HttpError({
						request: new Request("https://example.com"),
						response: Response.json(
							{ title: "Member Exists" },
							{
								status: 400,
								headers: { "content-type": "application/json" },
							},
						),
					}),
				),
			);

			const client = createTestClient(undefined as never);

			const response = await client.newsletters.subscribe.$post(
				{
					json: {
						email: "test@example.com",
					},
				},
				{ headers },
			);

			expect(response.status).toBe(400);
			await expect(response.json()).resolves.toEqual({
				message: "Already subscribed",
			});
		});

		it("should forward the Mailchimp fake or invalid email message", async () => {
			mailchimp.subscribe.mockResolvedValue(
				Result.err(
					new HttpError({
						request: new Request("https://example.com"),
						response: Response.json(
							{
								detail:
									"test@example.com looks fake or invalid, please enter a real email address.",
							},
							{
								status: 400,
								headers: { "content-type": "application/json" },
							},
						),
					}),
				),
			);

			const client = createTestClient(undefined as never);

			const response = await client.newsletters.subscribe.$post(
				{
					json: {
						email: "test@example.com",
					},
				},
				{ headers },
			);

			expect(response.status).toBe(400);
			await expect(response.json()).resolves.toEqual({
				message: "test@example.com looks fake or invalid, please enter a real email address.",
			});
		});

		it("should log the Mailchimp validation error payload", async () => {
			mailchimp.subscribe.mockResolvedValue(
				Result.err(
					new HttpError({
						request: new Request("https://example.com"),
						response: Response.json(
							{
								detail:
									"test@example.com looks fake or invalid, please enter a real email address.",
							},
							{
								status: 400,
								headers: { "content-type": "application/json" },
							},
						),
					}),
				),
			);

			const logger = {
				error: vi.fn(),
			};

			await expect(
				subscribeToNewsletter({ email: "test@example.com", logger }),
			).rejects.toMatchObject({
				status: 400,
			});

			expect(logger.error).toHaveBeenCalledWith(
				expect.objectContaining({
					email: "test@example.com",
					mailchimp: {
						detail: "test@example.com looks fake or invalid, please enter a real email address.",
					},
					status: 400,
				}),
				"Newsletter subscription failed",
			);
		});
	});
});
