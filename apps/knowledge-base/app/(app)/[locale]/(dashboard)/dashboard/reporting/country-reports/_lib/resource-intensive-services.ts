/**
 * The most services a country report may mark as resource-intensive (stored as `isImportant`).
 * National consortia generally declare one per year; a second one needs a justification in the
 * services screen's comment section. Enforced by the services form and by the save action.
 */
export const maxResourceIntensiveServices = 2;

interface ServiceMembership {
	serviceId: string;
	isCore: boolean;
}

/**
 * The ids of the report's services that are marked as resource-intensive. Marks on core services
 * (sized by their type, so a mark would have no effect) and on services outside the report are
 * ignored.
 */
export function getResourceIntensiveServiceIds(
	memberships: ReadonlyArray<ServiceMembership>,
	marks: Readonly<Record<string, unknown>> | undefined,
): Set<string> {
	return new Set(
		memberships
			.filter(
				(membership) => !membership.isCore && Object.hasOwn(marks ?? {}, membership.serviceId),
			)
			.map((membership) => membership.serviceId),
	);
}
