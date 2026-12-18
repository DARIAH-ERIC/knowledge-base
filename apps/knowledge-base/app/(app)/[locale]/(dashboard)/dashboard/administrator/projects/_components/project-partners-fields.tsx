"use client";

import type * as schema from "@dariah-eric/database/schema";
import { AsyncSelect } from "@dariah-eric/ui/async-select";
import { Button } from "@dariah-eric/ui/button";
import { Label } from "@dariah-eric/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@dariah-eric/ui/select";
import type { AsyncOption, AsyncOptionsFetchPageParams } from "@dariah-eric/ui/use-async-options";
import { PlusIcon } from "@heroicons/react/24/outline";
import { useExtracted } from "next-intl";
import { type ReactNode, useState } from "react";

import {
	type OrganisationalUnitOption,
	toOrganisationalUnitDocumentOptionsPage,
} from "@/lib/organisational-unit-options";

type ProjectRole = (typeof schema.projectRolesEnum)[number];

interface PartnerRow {
	unit: AsyncOption;
	roleId: string;
}

interface ProjectPartnersFieldsProps {
	roles: Array<{ id: string; role: ProjectRole }>;
}

/** Published organisations only: a project partner must point at a published organisation. */
async function fetchOrganisationalUnitOptionsPage(
	params: Readonly<AsyncOptionsFetchPageParams>,
): Promise<{ items: Array<AsyncOption>; total: number }> {
	const searchParams = new URLSearchParams({
		limit: String(params.limit),
		offset: String(params.offset),
	});

	if (params.q !== "") {
		searchParams.set("q", params.q);
	}

	const response = await fetch(`/api/organisational-units/options?${searchParams.toString()}`, {
		signal: params.signal,
	});

	if (!response.ok) {
		throw new Error("Failed to load organisations.");
	}

	return toOrganisationalUnitDocumentOptionsPage(
		(await response.json()) as { items: Array<OrganisationalUnitOption>; total: number },
	);
}

/**
 * Partner organisations and their roles, as part of a project form that creates a project. Submits
 * `partners.<index>.unitDocumentId` / `partners.<index>.roleId`, saved together with the project.
 *
 * Partners of an existing project are document-level relations edited on their own (see
 * `ProjectPartnersSection`); this is for a project that does not exist yet.
 */
export function ProjectPartnersFields(props: Readonly<ProjectPartnersFieldsProps>): ReactNode {
	const { roles } = props;

	const t = useExtracted();

	const roleLabels: Record<ProjectRole, string> = {
		affiliated: t("Affiliated"),
		coordinator: t("Coordinator"),
		funder: t("Funder"),
		participant: t("Participant"),
	};
	const roleLabelById = new Map(roles.map((role) => [role.id, roleLabels[role.role]]));

	const [partners, setPartners] = useState<Array<PartnerRow>>([]);
	const [unit, setUnit] = useState<AsyncOption | null>(null);
	const [roleId, setRoleId] = useState<string | null>(null);

	const isDuplicate =
		unit != null &&
		roleId != null &&
		partners.some((partner) => partner.unit.id === unit.id && partner.roleId === roleId);

	function addPartner(): void {
		if (unit == null || roleId == null || isDuplicate) {
			return;
		}
		setPartners((prev) => [...prev, { unit, roleId }]);
		setUnit(null);
		setRoleId(null);
	}

	return (
		<fieldset className="flex flex-col gap-y-4">
			<legend className="mbe-2 text-sm font-semibold text-fg">{t("Project partners")}</legend>

			{partners.length > 0 ? (
				<ul className="flex flex-col gap-y-1">
					{partners.map((partner, index) => (
						<li
							key={`${partner.unit.id}:${partner.roleId}`}
							className="flex items-center justify-between gap-x-4 text-sm"
						>
							<span>
								{partner.unit.name}{" "}
								<span className="text-muted-fg">({roleLabelById.get(partner.roleId)})</span>
							</span>
							<input
								name={`partners.${String(index)}.unitDocumentId`}
								type="hidden"
								value={partner.unit.id}
							/>
							<input
								name={`partners.${String(index)}.roleId`}
								type="hidden"
								value={partner.roleId}
							/>
							<Button
								aria-label={t("Remove partner {name}", { name: partner.unit.name })}
								className="text-danger hover:bg-danger/10 hover:text-danger"
								intent="plain"
								onPress={() => {
									setPartners((prev) => prev.filter((_, i) => i !== index));
								}}
								size="sm"
							>
								{t("Remove")}
							</Button>
						</li>
					))}
				</ul>
			) : (
				<p className="text-xs text-muted-fg">{t("No project partners.")}</p>
			)}

			{/* Neither picker is a form field of its own: only the rows added above are submitted. */}
			<AsyncSelect
				aria-label={t("Partner")}
				emptyMessage={t("No organisations found.")}
				fetchPage={fetchOrganisationalUnitOptionsPage}
				initialItems={[]}
				initialTotal={0}
				label={t("Partner")}
				onSelect={setUnit}
				placeholder={t("No partner selected")}
				selectedItem={unit}
			/>
			<Select
				onChange={(key) => {
					setRoleId(key == null ? null : String(key));
				}}
				value={roleId}
			>
				<Label>{t("Partner role")}</Label>
				<SelectTrigger />
				<SelectContent>
					{roles.map((role) => (
						<SelectItem key={role.id} id={role.id}>
							{roleLabels[role.role]}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{isDuplicate ? (
				<p className="text-xs text-danger">{t("This partner already exists.")}</p>
			) : null}
			<Button
				className="self-start"
				intent="outline"
				isDisabled={unit == null || roleId == null || isDuplicate}
				onPress={addPartner}
				size="sm"
			>
				<PlusIcon />
				{t("Add partner")}
			</Button>
		</fieldset>
	);
}
