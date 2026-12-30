import { STATUS_CODES } from "node:http";

import { HttpError } from "@dariah-eric/request/errors";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import type { Logger } from "@/middlewares/logger";
import { type GetCampaignsResponse, mailchimp } from "@/services/mailchimp";

interface MailchimpErrorResponse {
	detail?: string;
	errors?: Array<{
		field?: string;
		message?: string;
	}>;
	title?: string;
}

interface GetNewslettersParams {
	/** @default 10 */
	limit?: number;
	/** @default 0 */
	offset?: number;
	year?: number;
	logger?: Pick<Logger, "error">;
}

function getYearSendTimeRange(year: number): { beforeSendTime: string; sinceSendTime: string } {
	return {
		sinceSendTime: `${year}-01-01T00:00:00+00:00`,
		beforeSendTime: `${year + 1}-01-01T00:00:00+00:00`,
	};
}

interface CacheEntry {
	result: GetCampaignsResponse;
	/** When to ask Mailchimp again. Expired entries are kept, to fall back to when that request fails. */
	expiresAt: number;
}

const cacheDuration = 1000 * 60 * 5;
/**
 * Requests can take seconds to fail, so don't try again on every request while Mailchimp is
 * unavailable.
 */
const retryDelay = 1000 * 30;
/** Query params are user input, so the number of entries must be limited. */
const maxCacheEntries = 100;

const cache = new Map<string, CacheEntry>();

async function getCampaigns(params: GetNewslettersParams): Promise<GetCampaignsResponse> {
	const { limit, offset, year, logger } = params;

	const key = JSON.stringify([limit, offset, year]);
	const cached = cache.get(key);

	if (cached != null && Date.now() < cached.expiresAt) {
		return cached.result;
	}

	const sendTimeRange = year != null ? getYearSendTimeRange(year) : {};

	const response = await mailchimp.get({ count: limit, offset, status: "sent", ...sendTimeRange });

	if (response.isErr() && cached != null) {
		logger?.error({ err: response.error }, "Fetching newsletters failed, using cached response");

		cached.expiresAt = Date.now() + retryDelay;

		return cached.result;
	}

	const result = response.unwrap().data;

	/** Maps iterate in insertion order, so the first entry is the one updated least recently. */
	cache.delete(key);
	if (cache.size >= maxCacheEntries) {
		const [oldestKey] = cache.keys();
		cache.delete(oldestKey!);
	}
	cache.set(key, { result, expiresAt: Date.now() + cacheDuration });

	return result;
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export async function getNewsletters(params: GetNewslettersParams) {
	const { limit = 10, offset = 0, year, logger } = params;

	const result = await getCampaigns({ limit, offset, year, logger });

	const total = result.total_items;
	const data = result.campaigns.map((campaign) => {
		return {
			id: campaign.id,
			// oxlint-disable-next-line typescript/no-unnecessary-condition -- mailchimp responses do not always match their types.
			subject_line: campaign.settings.subject_line ?? campaign.settings.title ?? "",
			// oxlint-disable-next-line typescript/no-unnecessary-condition -- mailchimp responses do not always match their types.
			send_time: campaign.send_time ?? null,
			archive_url: campaign.archive_url,
			status: campaign.status,
		};
	});

	return { data, limit, offset, total };
}

interface SubscribeToNewsletterParams {
	email: string;
	logger?: Pick<Logger, "error">;
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types
export async function subscribeToNewsletter(params: SubscribeToNewsletterParams) {
	const { email, logger } = params;

	const result = await mailchimp.subscribe({ email });

	if (result.isErr()) {
		const error = result.error;

		if (HttpError.is(error)) {
			const { status } = error.response;
			let responseStatus = status;
			let message = STATUS_CODES[status] ?? STATUS_CODES[500];
			let data: MailchimpErrorResponse | undefined;

			if (status >= 400 && status < 500) {
				try {
					data = (await error.response.json()) as MailchimpErrorResponse;

					if (status === 400 && data.title === "Member Exists") {
						/** The website shows its own message for this status. */
						responseStatus = 409;
						message = "Already subscribed";
					}

					if (
						status === 400 &&
						data.detail === `${email} looks fake or invalid, please enter a real email address.`
					) {
						message = data.detail;
					}
				} catch {
					/** Noop */
				}
			}

			logger?.error(
				{
					email,
					err: error,
					mailchimp: data,
					status,
				},
				"Newsletter subscription failed",
			);

			throw new HTTPException(responseStatus as ContentfulStatusCode, {
				cause: error,
				message,
			});
		}

		throw new HTTPException(500, {
			cause: error,
			message: STATUS_CODES[500],
		});
	}

	const { email_address } = result.value.data;

	return { email: email_address };
}
