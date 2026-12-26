import type { User } from "@dariah-eric/auth";
import type * as schema from "@dariah-eric/database/schema";

import { assertAdminUser } from "@/lib/data/assert-admin-user";
import { resolveSelectedDetailVersion } from "@/lib/data/entity-detail-view";
import { ensureDraftVersion, getDocumentLifecycleState } from "@/lib/data/entity-lifecycle";
import { type AdaptedEntityType, getLifecycleAdapter } from "@/lib/data/lifecycle-adapters";
import { db } from "@/lib/db";

interface DocumentParams {
	/** Slugs are unique per entity type only, so a slug alone does not identify a document. */
	entityType: AdaptedEntityType;
	slug: string;
	/** Narrows `organisational_units`, which share one slug namespace across all unit types. */
	unitType?: typeof schema.organisationalUnitTypes.$inferSelect.type;
}

/** What a details page takes from its route: the slug, and the `?version=` search param. */
export interface DetailsParams {
	slug: string;
	version: string | Array<string> | undefined;
}

async function getDocumentId(params: DocumentParams): Promise<string | null> {
	const { entityType, slug, unitType } = params;

	if (unitType != null) {
		const unit = await db.query.organisationalUnits.findFirst({
			where: { entityVersion: { entity: { slug } }, type: { type: unitType } },
			columns: {},
			with: { entityVersion: { columns: { entityId: true } } },
		});

		return unit?.entityVersion.entityId ?? null;
	}

	const entity = await db.query.entities.findFirst({
		where: { slug, type: { type: entityType } },
		columns: { id: true },
	});

	return entity?.id ?? null;
}

export interface DetailsVersion {
	documentId: string;
	hasDraftChanges: boolean;
	isPublished: boolean;
	selectedVersion: "draft" | "published";
	versionId: string;
}

/** The version a details page shows. Read-only: viewing a document never creates a draft. */
export async function getDetailsVersionForAdmin(
	currentUser: Pick<User, "role">,
	params: DocumentParams & DetailsParams,
): Promise<DetailsVersion | null> {
	assertAdminUser(currentUser);

	const documentId = await getDocumentId(params);

	if (documentId == null) {
		return null;
	}

	const state = await resolveSelectedDetailVersion(documentId, params.version);

	if (state == null) {
		return null;
	}

	const { hasDraftChanges, publishedId, selectedVersion, versionId } = state;

	return {
		documentId,
		hasDraftChanges,
		isPublished: publishedId != null,
		selectedVersion,
		versionId,
	};
}

export interface EditVersion {
	documentId: string;
	hasDraftChanges: boolean;
	isPublished: boolean;
	versionId: string;
}

/** The draft an edit page works on. Creates it from the published version when there is none yet. */
export async function getEditVersionForAdmin(
	currentUser: Pick<User, "role">,
	params: DocumentParams,
): Promise<EditVersion | null> {
	assertAdminUser(currentUser);

	const documentId = await getDocumentId(params);

	if (documentId == null) {
		return null;
	}

	return db.transaction(async (tx) => {
		const versionId = await ensureDraftVersion(
			tx,
			documentId,
			getLifecycleAdapter(params.entityType),
		);
		const { hasDraftChanges, publishedId } = await getDocumentLifecycleState(tx, documentId);

		return { documentId, hasDraftChanges, isPublished: publishedId != null, versionId };
	});
}
