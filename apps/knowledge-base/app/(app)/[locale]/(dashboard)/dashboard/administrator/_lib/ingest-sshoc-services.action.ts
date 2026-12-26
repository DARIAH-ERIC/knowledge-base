"use server";

import { assert } from "@acdh-oeaw/lib";
import { createActionStateError, createActionStateSuccess } from "@dariah-eric/next-lib/actions";
import { getExtracted } from "next-intl/server";

import { startAdminTask } from "@/lib/admin-tasks/start-admin-task";
import { createServerAction } from "@/lib/server/create-server-action";

export const ingestSshocServicesAction = createServerAction(
	{ access: "admin" },
	async function ingestSshocServicesAction(_state, _formData, { user }) {
		const t = await getExtracted();

		assert(user != null);

		const outcome = await startAdminTask("ingest_sshoc_services", user.id);

		if (outcome.status === "already_running") {
			return createActionStateError({
				message: t("An SSHOC services ingest is already running."),
			});
		}

		return createActionStateSuccess({
			message: t("Started ingesting SSHOC services in the background."),
		});
	},
);
