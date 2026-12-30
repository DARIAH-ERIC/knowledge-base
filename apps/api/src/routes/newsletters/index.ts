import { rateLimiter } from "hono-rate-limiter";
import { HTTPException } from "hono/http-exception";

import { createRouter } from "@/lib/factory";
import { describeRoute } from "@/lib/openapi/describe-route";
import { resolver } from "@/lib/openapi/resolver";
import {
	BAD_REQUEST,
	CONFLICT,
	INTERNAL_SERVER_ERROR,
	UNAUTHORIZED,
} from "@/lib/openapi/responses";
import { validate, validator } from "@/lib/openapi/validator";
import { GetNewsletters, SubscribeNewsletter } from "@/routes/newsletters/schemas";
import { getNewsletters, subscribeToNewsletter } from "@/routes/newsletters/service";
import { env } from "~/config/env.config";
import { newsletterConfig } from "~/config/rate-limiter.config";

export const router = createRouter()
	/** GET /api/newsletters */
	.get(
		"/",
		describeRoute({
			tags: ["newsletters"],
			summary: "Get newsletters",
			description: "Retrieve a paginated list of newsletter campaigns from Mailchimp",
			operationId: "getNewsletters",
			"x-cache-tags": [],
			responses: {
				200: {
					description: "Success response",
					content: {
						"application/json": {
							schema: resolver(GetNewsletters.ResponseSchema),
						},
					},
				},
				...BAD_REQUEST,
			},
		}),
		validator("query", GetNewsletters.QuerySchema),
		async (c) => {
			const { limit, offset, year } = c.req.valid("query");

			const logger = c.get("logger");

			const data = await getNewsletters({ limit, offset, year, logger });

			const payload = await validate(GetNewsletters.ResponseSchema, data, 500);

			return c.json(payload);
		},
	)

	/** POST /api/newsletters/subscribe */
	.post(
		"/subscribe",
		describeRoute({
			tags: ["newsletters"],
			summary: "Subscribe to newsletter",
			description:
				"Subscribe an email address to the Mailchimp mailing list. Requires the api access token; the website forwards the visitor's ip address in the `x-client-ip` header, which the rate limit is counted against.",
			operationId: "subscribeToNewsletter",
			"x-cache-tags": [],
			requestBody: {
				required: true,
				content: {
					"application/json": {
						schema: SubscribeNewsletter.RequestSchema,
					},
				},
			},
			responses: {
				201: {
					description: "Subscription created",
					content: {
						"application/json": {
							schema: resolver(SubscribeNewsletter.ResponseSchema),
						},
					},
				},
				...BAD_REQUEST,
				...UNAUTHORIZED,
				...CONFLICT,
				...INTERNAL_SERVER_ERROR,
			},
			security: [{ apiAccessToken: [] }],
		}),
		async (c, next) => {
			if (env.API_ACCESS_TOKEN == null) {
				throw new Error("Missing API_ACCESS_TOKEN");
			}

			if (c.req.header("x-api-access-token") !== env.API_ACCESS_TOKEN) {
				throw new HTTPException(401, { message: "Unauthorized" });
			}

			await next();
		},
		rateLimiter(newsletterConfig),
		validator("json", SubscribeNewsletter.RequestSchema),
		async (c) => {
			const { email } = c.req.valid("json");
			const logger = c.get("logger");

			const data = await subscribeToNewsletter({ email, logger });

			const payload = await validate(SubscribeNewsletter.ResponseSchema, data, 500);

			return c.json(payload, 201);
		},
	);
