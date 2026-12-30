import * as schema from "@dariah-eric/database/schema";

import { getDocumentVersions } from "@/lib/data/entity-lifecycle";
import type { Transaction } from "@/lib/db";
import { asc, eq } from "@/lib/db/sql";

export async function isProjectPartner(tx: Transaction, unitDocumentId: string): Promise<boolean> {
	const [row] = await tx
		.select({ id: schema.projectsToOrganisationalUnits.id })
		.from(schema.projectsToOrganisationalUnits)
		.where(eq(schema.projectsToOrganisationalUnits.unitDocumentId, unitDocumentId))
		.limit(1);

	return row != null;
}

/** What the api embeds of a partner in a project. */
async function getEmbeddedPartnerFields(tx: Transaction, versionId: string) {
	const [[unit], socialMedia] = await Promise.all([
		tx
			.select({
				acronym: schema.organisationalUnits.acronym,
				name: schema.organisationalUnits.name,
				ror: schema.organisationalUnits.ror,
			})
			.from(schema.organisationalUnits)
			.where(eq(schema.organisationalUnits.id, versionId)),
		tx
			.select({ id: schema.organisationalUnitsToSocialMedia.socialMediaId })
			.from(schema.organisationalUnitsToSocialMedia)
			.where(eq(schema.organisationalUnitsToSocialMedia.organisationalUnitId, versionId))
			.orderBy(
				asc(schema.organisationalUnitsToSocialMedia.position),
				asc(schema.organisationalUnitsToSocialMedia.socialMediaId),
			),
	]);

	return { ...unit, socialMediaIds: socialMedia.map((item) => item.id) };
}

/**
 * Whether publishing the unit's draft changes what projects show of it. Has to be called before
 * publishing, while the versions still differ.
 *
 * Projects only declare the `projects` tag to the website, not that of their partners: every change
 * to an institution or a membership would refresh every project otherwise. So the rare change which
 * does matter to them is detected here.
 */
export async function willChangeProjectPartner(
	tx: Transaction,
	unitDocumentId: string,
): Promise<boolean> {
	if (!(await isProjectPartner(tx, unitDocumentId))) {
		return false;
	}

	const { draftId, publishedId } = await getDocumentVersions(tx, unitDocumentId);
	// Projects only show published partners, so publishing for the first time makes it appear.
	if (draftId == null || publishedId == null) {
		return true;
	}

	const [draft, published] = await Promise.all([
		getEmbeddedPartnerFields(tx, draftId),
		getEmbeddedPartnerFields(tx, publishedId),
	]);

	return JSON.stringify(draft) !== JSON.stringify(published);
}
