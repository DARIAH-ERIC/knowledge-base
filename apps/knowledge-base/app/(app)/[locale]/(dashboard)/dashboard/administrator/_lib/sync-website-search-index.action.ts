"use server";

import { assert } from "@acdh-oeaw/lib";
import { createActionStateError, createActionStateSuccess } from "@dariah-eric/next-lib/actions";
import { getExtracted } from "next-intl/server";

import { startAdminTask } from "@/lib/admin-tasks/start-admin-task";
import { createServerAction } from "@/lib/server/create-server-action";

export const syncWebsiteSearchIndexAction = createServerAction(
	{ access: "admin" },
	async function syncWebsiteSearchIndexAction(_state, _formData, { user }) {
		const t = await getExtracted();

		assert(user != null);

		const outcome = await startAdminTask("sync_website_search_index", user.id);

		if (outcome.status === "already_running") {
			return createActionStateError({
				message: t("A re-sync of the website search index is already running."),
			});
		}

		return createActionStateSuccess({
			message: t("Started re-syncing the website search index in the background."),
		});
	},
);
