"use server";

import { assert } from "@acdh-oeaw/lib";
import * as schema from "@dariah-eric/database/schema";
import { getExtracted } from "next-intl/server";
import * as v from "valibot";

import { CreateInstitutionActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/institutions/_lib/create-institution.schema";
import { assertCan } from "@/lib/auth/permissions";
import { createInstitutionDraft } from "@/lib/data/create-institution-draft";
import { checkSshocMarketplaceActorIdAvailable } from "@/lib/data/sshoc-marketplace-actor-id";
import { notifyDraftEntityCreated } from "@/lib/email/send-delegated-change-notification";
import { createMutationAction } from "@/lib/server/create-mutation-action";

const CreateDelegatedInstitutionActionInputSchema = v.object({
	// Related entities and resources are curated by admins, so the delegated form does not offer them.
	...v.omit(CreateInstitutionActionInputSchema, ["relatedEntityIds", "relatedResourceIds"]).entries,
	// The section posts the country document id as a generic hidden `scopeDocumentId` field.
	scopeDocumentId: v.pipe(v.string(), v.uuid()),
});

/**
 * Creates a new institution as a draft and locates it in the coordinator's country
 * (`is_located_in`), so it becomes selectable in the country-scoped institution picker. Takes the
 * fields of the admin create form except relations; publishing remains an admin task. Authorized
 * against the country the caller is editing.
 */
export const createDelegatedInstitutionAction = createMutationAction({
	schema: CreateDelegatedInstitutionActionInputSchema,
	access: "signed-in",
	audit: { action: "create", subjectType: "institutions" },
	revalidate: "/[locale]/dashboard/countries",
	async preCheck({ input, ctx }) {
		await assertCan(ctx.user, "update", {
			type: "organisational_unit",
			id: input.scopeDocumentId,
		});
		return checkSshocMarketplaceActorIdAvailable({
			sshocMarketplaceActorId: input.sshocMarketplaceActorId,
		});
	},
	postCommit({ result, input, ctx }) {
		return notifyDraftEntityCreated({
			kind: "institution",
			documentId: result.subjectId,
			name: input.name,
			user: ctx.user,
			realUser: ctx.realUser,
			locale: ctx.locale,
		});
	},
	async mutate(tx, input) {
		const t = await getExtracted();

		const { documentId } = await createInstitutionDraft(tx, {
			...input,
			// Choosing the public URL is an administrator task, so a slug submitted from a delegated form is
			// ignored: the slug is generated from the name.
			requestedSlug: null,
			relatedEntityIds: [],
			relatedResourceIds: [],
		});

		const locatedInStatus = await tx.query.organisationalUnitStatus.findFirst({
			where: { status: "is_located_in" },
			columns: { id: true },
		});
		assert(locatedInStatus);

		await tx.insert(schema.organisationalUnitsRelations).values({
			unitDocumentId: documentId,
			relatedUnitDocumentId: input.scopeDocumentId,
			status: locatedInStatus.id,
			duration: { start: new Date() },
		});

		return {
			subjectId: documentId,
			auditSummary: { lifecycle: "draft" },
			successMessage: t("Institution saved as draft."),
			successData: { id: documentId, name: input.name },
		};
	},
});
