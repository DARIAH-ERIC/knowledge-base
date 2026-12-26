import type { User } from "@dariah-eric/auth";

import { assertAdmin, assertAuthenticated, assertNotImpersonating } from "@/lib/auth/session";

/**
 * Who may call a server action. Every action has to declare it, because every action is an endpoint
 * which anyone can call.
 *
 * - `admin`: admins; everyone else is redirected to the dashboard.
 * - `signed-in`: every signed-in user. An action which works on something only some users may change
 *   has to check that itself.
 * - `own-account`: like `signed-in`, but refused while impersonating. For anything that changes the
 *   credential behind the session, which must never be applied to the impersonated user's account.
 * - `public`: everyone, with no check at all. For visitors, and for sessions which are still being
 *   set up, whose actions check the session themselves.
 */
export type ActionAccess = "admin" | "own-account" | "public" | "signed-in";

export interface ActionCaller {
	/**
	 * The effective user -- whom the action is performed _as_, which is the impersonated user while
	 * impersonating. Null only for `public` actions.
	 */
	user: User | null;
	/** The account that actually authenticated; differs from `user` only while impersonating. */
	realUser: User | null;
	isImpersonating: boolean;
}

export async function assertActionAccess(access: ActionAccess): Promise<ActionCaller> {
	switch (access) {
		case "admin": {
			return assertAdmin();
		}
		case "own-account": {
			return assertNotImpersonating();
		}
		case "signed-in": {
			return assertAuthenticated();
		}
		case "public": {
			return { user: null, realUser: null, isImpersonating: false };
		}
	}
}
