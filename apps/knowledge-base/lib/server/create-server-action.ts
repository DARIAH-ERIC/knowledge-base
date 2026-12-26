import { assert, log } from "@acdh-oeaw/lib";
import {
	type ActionState,
	type ValidationErrors,
	createActionStateError,
} from "@dariah-eric/next-lib/actions";
import { globalPostRequestRateLimit } from "@dariah-eric/next-lib/rate-limiter";
import { getExtracted } from "next-intl/server";
import { headers } from "next/headers";
import { unstable_rethrow as rethrow } from "next/navigation";

import {
	type ActionAccess,
	type ActionCaller,
	assertActionAccess,
} from "@/lib/server/action-access";
import { getUserFacingErrorMessage } from "@/lib/server/get-user-facing-error-message";

export type ServerAction<TData = unknown, TValidationErrors extends object = ValidationErrors> = (
	state: ActionState<TData, TValidationErrors>,
	formData: FormData,
) => Promise<ActionState<TData, TValidationErrors>>;

export type ServerActionHandler<
	TData = unknown,
	TValidationErrors extends object = ValidationErrors,
> = (
	state: ActionState<TData, TValidationErrors>,
	formData: FormData,
	ctx: ActionCaller,
) => Promise<ActionState<TData, TValidationErrors>>;

export interface CreateServerActionOptions {
	access: ActionAccess;
	/**
	 * The action deletes a record, so a foreign-key violation means other records still refer to it
	 * rather than that a related record has gone missing.
	 */
	isDelete?: boolean;
}

/**
 * Test-only failure injection: if `E2E_FAILURE_INJECTION` is set in the server environment AND the
 * incoming request carries the `x-e2e-force-failure` header, the wrapped action throws so the
 * wrapper's catch returns an error state. The env var is set by Playwright's webServer config so it
 * cannot accidentally enable this in production.
 */
async function shouldInjectFailure(): Promise<boolean> {
	// oxlint-disable-next-line node/no-process-env
	if (process.env.E2E_FAILURE_INJECTION !== "1") {
		return false;
	}

	const headerStore = await headers();
	return headerStore.get("x-e2e-force-failure") != null;
}

export function createServerAction<
	TData = unknown,
	TValidationErrors extends object = ValidationErrors,
>(
	options: CreateServerActionOptions,
	handler: ServerActionHandler<TData, TValidationErrors>,
): ServerAction<TData, TValidationErrors> {
	assert(options.access, "Server actions must declare their `access`.");

	return async (state: ActionState<TData, TValidationErrors>, formData: FormData) => {
		const t = await getExtracted();

		try {
			if (await shouldInjectFailure()) {
				throw new Error("e2e: forced failure via x-e2e-force-failure header");
			}

			if (!(await globalPostRequestRateLimit())) {
				return createActionStateError<TValidationErrors>({ message: t("Too many requests.") });
			}

			const caller = await assertActionAccess(options.access);

			return await handler(state, formData, caller);
		} catch (error) {
			rethrow(error);

			log.error(error);
			const message = await getUserFacingErrorMessage(error, { isDelete: options.isDelete });

			return createActionStateError<TValidationErrors>({
				formData,
				message: message ?? t("Internal server error."),
			});
		}
	};
}
