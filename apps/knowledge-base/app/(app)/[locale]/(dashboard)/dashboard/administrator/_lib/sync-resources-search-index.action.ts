"use server";

import { assert } from "@acdh-oeaw/lib";
import { createActionStateError, createActionStateSuccess } from "@dariah-eric/next-lib/actions";
import { getExtracted } from "next-intl/server";

import { startAdminTask } from "@/lib/admin-tasks/start-admin-task";
import { createServerAction } from "@/lib/server/create-server-action";

export const syncResourcesSearchIndexAction = createServerAction(
	{ access: "admin" },
	async function syncResourcesSearchIndexAction(_state, _formData, { user }) {
		const t = await getExtracted();

		assert(user != null);

		const outcome = await startAdminTask("sync_resources_search_index", user.id);

		if (outcome.status === "already_running") {
			return createActionStateError({
				message: t("A re-sync of the resources search index is already running."),
			});
		}

		return createActionStateSuccess({
			message: t("Started re-syncing the resources search index in the background."),
		});
	},
);
