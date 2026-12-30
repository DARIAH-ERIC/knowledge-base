import { define } from "@dariah-eric/env";
import * as v from "valibot";

const validate = define({
	envVars: v.object({
		/** Number of reverse proxies in front of the app, used to find the client in `x-forwarded-for`. */
		TRUSTED_PROXY_COUNT: v.optional(
			v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(1)),
			"1",
		),
	}),
});

export const env = validate({
	environment: {
		TRUSTED_PROXY_COUNT: process.env.TRUSTED_PROXY_COUNT,
	},
}).unwrap();
