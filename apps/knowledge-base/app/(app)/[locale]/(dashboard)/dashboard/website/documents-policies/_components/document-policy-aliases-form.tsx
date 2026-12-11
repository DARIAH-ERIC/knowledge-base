"use client";

import type * as schema from "@dariah-eric/database/schema";
import { createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { Button } from "@dariah-eric/ui/button";
import { Description, FieldError, Label } from "@dariah-eric/ui/field";
import { Form } from "@dariah-eric/ui/form";
import { FormStatus } from "@dariah-eric/ui/form-status";
import {
	SearchableSelect,
	SearchableSelectContent,
	SearchableSelectInput,
	SearchableSelectItem,
} from "@dariah-eric/ui/searchable-select";
import { useExtracted } from "next-intl";
import { Fragment, type ReactNode, useActionState, useState } from "react";

import {
	FormLayout,
	FormSection,
} from "@/app/(app)/[locale]/(dashboard)/dashboard/_components/form-section";
import { updateDocumentPolicyAliasesAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/website/documents-policies/_lib/update-document-policy-aliases.action";

interface AliasOption {
	/** Entity id of a published documents-policies entry. */
	id: string;
	title: string;
}

/** Display label per alias key, shared by the form and the badges in the documents list. */
export function useDocumentPolicyAliasLabels(): Record<schema.DocumentPolicyAliasKey, string> {
	const t = useExtracted();

	return {
		statutes: t("Current statutes"),
		"internal-rules-of-procedure": t("Current internal rules of procedure"),
	};
}

/** Public website url that serves the document or policy each alias points to. */
const aliasUrls: Record<schema.DocumentPolicyAliasKey, string> = {
	statutes: "https://www.dariah.eu/about/documents/statutes",
	"internal-rules-of-procedure": "https://www.dariah.eu/about/documents/irp",
};

interface DocumentPolicyAliasesFormProps {
	/** Entity id each alias points to, `null` when the alias is not set. */
	aliases: Record<schema.DocumentPolicyAliasKey, string | null>;
	options: Array<AliasOption>;
}

export function DocumentPolicyAliasesForm(
	props: Readonly<DocumentPolicyAliasesFormProps>,
): ReactNode {
	const { aliases, options } = props;

	const t = useExtracted();

	const [state, action, isPending] = useActionState(
		updateDocumentPolicyAliasesAction,
		createActionStateInitial(),
	);

	const labels = useDocumentPolicyAliasLabels();

	return (
		<FormLayout>
			<Form action={action} className="flex flex-col gap-y-6" state={state}>
				<FormSection
					description={t(
						"Choose the published document or policy the website serves at each of these stable urls. Links to them keep working when a new version replaces the current one.",
					)}
					title={t("Stable links")}
				>
					{(Object.keys(labels) as Array<schema.DocumentPolicyAliasKey>).map((key) => (
						<AliasSelect
							key={key}
							defaultValue={aliases[key]}
							label={labels[key]}
							name={key}
							options={options}
							url={aliasUrls[key]}
						/>
					))}
				</FormSection>

				<div className="flex items-center justify-end gap-x-3">
					<FormStatus className="text-sm" state={state} />

					<Button isPending={isPending} type="submit">
						{isPending ? <span aria-hidden={true}>{t("Saving...")}</span> : t("Save")}
					</Button>
				</div>
			</Form>
		</FormLayout>
	);
}

interface AliasSelectProps {
	defaultValue: string | null;
	label: string;
	name: string;
	options: Array<AliasOption>;
	url: string;
}

function AliasSelect(props: Readonly<AliasSelectProps>): ReactNode {
	const { defaultValue, label, name, options, url } = props;

	const t = useExtracted();

	const [value, setValue] = useState<string | null>(defaultValue);

	return (
		<Fragment>
			<SearchableSelect
				onChange={(key) => {
					setValue(key == null || key === "none" ? null : String(key));
				}}
				value={value ?? "none"}
			>
				<Label>{label}</Label>
				<SearchableSelectInput placeholder={t("Search documents and policies...")} />
				<Description>{url}</Description>
				<FieldError />
				<SearchableSelectContent>
					<SearchableSelectItem id="none" textValue={t("None")}>
						{t("None")}
					</SearchableSelectItem>
					{options.map((option) => (
						<SearchableSelectItem key={option.id} id={option.id} textValue={option.title}>
							{option.title}
						</SearchableSelectItem>
					))}
				</SearchableSelectContent>
			</SearchableSelect>
			{value != null ? <input name={name} type="hidden" value={value} /> : null}
		</Fragment>
	);
}
