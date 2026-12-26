import type { User } from "@dariah-eric/auth";
import { forbidden } from "next/navigation";

/**
 * The primary permission gate for admin-only data. Loaders named `...ForAdmin` call this before
 * they touch the database. Layouts check as well, but only as a fallback: a request can be crafted
 * so that next.js renders a page without rendering its layouts.
 */
export function assertAdminUser(user: Pick<User, "role">): void {
	if (user.role !== "admin") {
		forbidden();
	}
}
