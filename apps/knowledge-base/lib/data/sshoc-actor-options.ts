import { createSshocClient } from "@dariah-eric/client-sshoc";

import { env } from "@/config/env.config";

export interface SshocActorOption {
	/** The numeric id of the actor, as a string. */
	id: string;
	name: string;
	/** The id and website, because names in the marketplace are not unique. */
	description: string;
}

interface GetSshocActorOptionsParams {
	limit: number;
	offset: number;
	q?: string;
}

/**
 * Searches the organisations and people ("actors") of the SSHOC marketplace by name. Returns `null`
 * when the marketplace is not configured, or cannot be reached.
 */
export async function getSshocActorOptions(
	params: Readonly<GetSshocActorOptionsParams>,
): Promise<{ items: Array<SshocActorOption>; total: number } | null> {
	const { limit, offset, q } = params;

	const baseUrl = env.SSHOC_MARKETPLACE_API_BASE_URL;
	if (baseUrl == null) {
		return null;
	}

	const result = await createSshocClient({ config: { baseUrl } }).actors.search({
		page: Math.floor(offset / limit) + 1,
		perpage: limit,
		q,
	});
	if (result.isErr()) {
		return null;
	}

	const { actors, hits } = result.value.data;

	return {
		items: actors.map((actor) => {
			return {
				id: String(actor.id),
				name: actor.name,
				description: [String(actor.id), actor.website].filter(Boolean).join(" · "),
			};
		}),
		total: hits,
	};
}
