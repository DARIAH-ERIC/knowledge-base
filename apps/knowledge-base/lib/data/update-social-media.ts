import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";

import { isSocialMediaLinkedToPublishedEric } from "@/lib/data/social-media-relations";
import type { Transaction } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { dispatchWebhook } from "@/lib/webhook/dispatch-webhook";

interface UpdateSocialMediaInput {
	id: string;
	name: string;
	url: string;
	type: (typeof schema.socialMediaTypesEnum)[number];
	duration?: { start?: Date; end?: Date };
}

/** Caller must check that the user may update the record. */
export async function updateSocialMedia(
	tx: Transaction,
	input: UpdateSocialMediaInput,
): Promise<{ affectsSiteMetadata: boolean }> {
	const affectsSiteMetadata = await isSocialMediaLinkedToPublishedEric(tx, [input.id]);

	const socialMediaType = await tx.query.socialMediaTypes.findFirst({
		where: { type: input.type },
		columns: { id: true },
	});
	assert(socialMediaType, "Social media type not found.");

	await tx
		.update(schema.socialMedia)
		.set({
			name: input.name,
			url: input.url,
			typeId: socialMediaType.id,
			duration:
				input.duration?.start != null || input.duration?.end != null
					? { start: input.duration.start, end: input.duration.end }
					: null,
		})
		.where(eq(schema.socialMedia.id, input.id));

	return { affectsSiteMetadata };
}

/**
 * Records are shared by organisational units and projects, so any of their api payloads may embed
 * the changed one.
 */
export async function dispatchSocialMediaWebhook(affectsSiteMetadata: boolean): Promise<void> {
	await dispatchWebhook({
		tags: ["social-media", ...(affectsSiteMetadata ? (["site-metadata"] as const) : [])],
	});
}

/**
 * Locks the record until the transaction ends. Linking a record needs a lock on it as well, so it
 * cannot be linked to anything else between checking its links and changing it.
 */
export async function lockSocialMedia(tx: Transaction, id: string): Promise<void> {
	await tx
		.select({ id: schema.socialMedia.id })
		.from(schema.socialMedia)
		.where(eq(schema.socialMedia.id, id))
		.for("update");
}
