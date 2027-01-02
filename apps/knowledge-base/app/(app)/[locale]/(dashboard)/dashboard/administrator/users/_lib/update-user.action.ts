"use server";

import * as schema from "@dariah-eric/database/schema";
import { createActionStateError } from "@dariah-eric/next-lib/actions";
import { getExtracted } from "next-intl/server";

import {
	canManageAdminAccounts,
	countAdminManagers,
	isRemovingAdminManagementPrivilege,
	lockAdminManagers,
} from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/users/_lib/admin-management";
import { UpdateUserActionInputSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/users/_lib/update-user.schema";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { eq } from "@/lib/db/sql";
import { createMutationAction } from "@/lib/server/create-mutation-action";
import { UserFacingError } from "@/lib/user-facing-error";

export const updateUserAction = createMutationAction({
	schema: UpdateUserActionInputSchema,
	access: "admin",
	audit: { action: "update", subjectType: "users" },
	revalidate: "/[locale]/dashboard/administrator/users",
	redirect: "/dashboard/administrator/users",

	async preCheck({ input, ctx }) {
		const t = await getExtracted();
		const canManageAdminsFlag = input.role === "admin" && input.canManageAdmins === "true";

		const existing = await db.query.users.findFirst({
			where: { id: input.id },
			columns: { email: true, role: true, canManageAdmins: true },
		});

		if (existing == null) {
			return createActionStateError({ message: t("User not found.") });
		}

		const isPrivilegedUser = existing.role === "admin" || input.role === "admin";
		if (isPrivilegedUser && !canManageAdminAccounts(ctx.user)) {
			return createActionStateError({
				message: t("You are not allowed to change admin accounts."),
			});
		}

		if (
			ctx.user.id === input.id &&
			isRemovingAdminManagementPrivilege(existing, {
				role: input.role,
				canManageAdmins: canManageAdminsFlag,
			})
		) {
			return createActionStateError({
				message: t("You cannot remove your own ability to manage admin accounts."),
			});
		}

		if (
			isRemovingAdminManagementPrivilege(existing, {
				role: input.role,
				canManageAdmins: canManageAdminsFlag,
			}) &&
			(await countAdminManagers()) <= 1
		) {
			return createActionStateError({
				message: t("At least one admin user must be allowed to manage admin accounts."),
			});
		}

		if (
			existing.email.toLowerCase() !== input.email.toLowerCase() &&
			!(await auth.isEmailAvailable(input.email))
		) {
			return createActionStateError({
				message: t("This email address is already in use."),
			});
		}

		return undefined;
	},

	async mutate(tx, input, ctx) {
		const canManageAdminsFlag = input.role === "admin" && input.canManageAdmins === "true";

		// Checked again under a lock, because other admins may have changed since `preCheck` ran.
		await lockAdminManagers(tx);

		const existing = await tx.query.users.findFirst({
			where: { id: input.id },
			columns: { role: true, canManageAdmins: true },
		});
		if (existing == null) {
			throw new UserFacingError("record-not-found");
		}

		if (existing.role === "admin" && !canManageAdminAccounts(ctx.user)) {
			throw new UserFacingError("admin-account-change-not-allowed");
		}

		if (
			isRemovingAdminManagementPrivilege(existing, {
				role: input.role,
				canManageAdmins: canManageAdminsFlag,
			}) &&
			(await countAdminManagers(tx)) <= 1
		) {
			throw new UserFacingError("last-admin-manager");
		}

		await tx
			.update(schema.users)
			.set({
				name: input.name,
				email: input.email,
				role: input.role,
				canManageAdmins: canManageAdminsFlag,
				// The form submits actor *document* ids.
				personDocumentId: input.personId ?? null,
				organisationalUnitDocumentId: input.organisationalUnitId ?? null,
			})
			.where(eq(schema.users.id, input.id));

		return { subjectId: input.id };
	},
});
