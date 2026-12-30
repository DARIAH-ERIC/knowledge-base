import { SidebarInset, SidebarProvider } from "@dariah-eric/ui/sidebar";
import { getExtracted } from "next-intl/server";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Fragment, type ReactNode } from "react";

import { AssetPermissionsProvider } from "@/app/(app)/[locale]/(dashboard)/dashboard/_components/asset-permissions-context";
import { DashboardCommandPaletteProvider } from "@/app/(app)/[locale]/(dashboard)/dashboard/_components/dashboard-command-palette";
import { DashboardSidebar } from "@/app/(app)/[locale]/(dashboard)/dashboard/_components/dashboard-sidebar";
import { DashboardSidebarNav } from "@/app/(app)/[locale]/(dashboard)/dashboard/_components/dashboard-sidebar-nav";
import { ImpersonationBanner } from "@/app/(app)/[locale]/_components/impersonation-banner";
import { SkipLink } from "@/components/skip-link";
import { canUploadAssets } from "@/lib/auth/asset-permissions";
import { getDashboardCapabilities } from "@/lib/auth/permissions";
import { assertAuthenticated } from "@/lib/auth/session";
import { getUserOrganisationalUnitScopes } from "@/lib/data/user-organisational-units";

const mainContentId = "main-content";

interface DashbardLayoutProps extends LayoutProps<"/[locale]/dashboard"> {
	breadcrumbs: ReactNode;
}

export default async function DashbardLayout(
	props: Readonly<DashbardLayoutProps>,
): Promise<ReactNode> {
	const { breadcrumbs, children } = props;

	const t = await getExtracted();

	/**
	 * We cannot access the database when building the app in github actions, so we need to ensure
	 * that all database access happens at request time only.
	 */
	await connection();

	const store = await cookies();
	const sidebarState = store.get("sidebar_state");
	const defaultOpen = sidebarState ? sidebarState.value === "true" : true;

	const { isImpersonating, realUser, user } = await assertAuthenticated();
	const [organisationalUnitScopes, canUpload, capabilities] = await Promise.all([
		getUserOrganisationalUnitScopes(user),
		canUploadAssets(user),
		getDashboardCapabilities(user),
	]);

	return (
		<Fragment>
			<SkipLink href={`#${mainContentId}`}>{t("Skip to main content")}</SkipLink>

			<SidebarProvider className="min-block-svh" defaultOpen={defaultOpen}>
				<DashboardCommandPaletteProvider
					capabilities={capabilities}
					isAdmin={user.role === "admin"}
					organisationalUnitScopes={organisationalUnitScopes}
				>
					<DashboardSidebar
						capabilities={capabilities}
						collapsible="dock"
						hasPerson={user.personDocumentId != null}
						isAdmin={user.role === "admin"}
						organisationalUnitScopes={organisationalUnitScopes}
					/>

					<SidebarInset>
						{isImpersonating ? (
							<ImpersonationBanner
								impersonatedUserIsEmailVerified={user.isEmailVerified}
								impersonatedUserIsTwoFactorRegistered={user.isTwoFactorRegistered}
								impersonatedUserName={user.name}
								realUserName={realUser.name}
							/>
						) : null}

						<DashboardSidebarNav breadcrumbs={breadcrumbs} user={user} />

						{/* The target of the skip link, which also skips the breadcrumbs and the user menu above. */}
						<div
							className="flex flex-1 flex-col gap-y-(--layout-padding) p-(--layout-padding) outline-hidden [--layout-padding:--spacing(4)] sm:[--layout-padding:--spacing(6)]"
							id={mainContentId}
							tabIndex={-1}
						>
							<AssetPermissionsProvider
								value={{ canUpload, canEditMetadata: user.role === "admin" }}
							>
								{children}
							</AssetPermissionsProvider>
						</div>
					</SidebarInset>
				</DashboardCommandPaletteProvider>
			</SidebarProvider>
		</Fragment>
	);
}
