import * as schema from "@dariah-eric/database/schema";

import { type Database, type Transaction, db } from "@/lib/db";
import { and, eq, sql } from "@/lib/db/sql";

type AdminManagementActor = Pick<schema.User, "canManageAdmins" | "role">;

export function canManageAdminAccounts(
	user: Pick<AdminManagementActor, "canManageAdmins" | "role">,
): boolean {
	return user.role === "admin" && user.canManageAdmins;
}

/**
 * Lets only one transaction at a time change who can manage admin accounts. Take the lock before
 * counting them: two admins removing each other would otherwise both still see the other one.
 */
export async function lockAdminManagers(tx: Transaction): Promise<void> {
	await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('admin_managers'))`);
}

export async function countAdminManagers(queryDb: Database | Transaction = db): Promise<number> {
	return queryDb.$count(
		schema.users,
		and(eq(schema.users.role, "admin"), eq(schema.users.canManageAdmins, true)),
	);
}

export function isRemovingAdminManagementPrivilege(
	existingUser: Pick<schema.User, "canManageAdmins" | "role">,
	nextUser: Pick<schema.User, "canManageAdmins" | "role">,
): boolean {
	return existingUser.role === "admin" && existingUser.canManageAdmins && !nextUser.canManageAdmins;
}
