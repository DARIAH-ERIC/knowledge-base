"use client";

import { AsyncSelect } from "@dariah-eric/ui/async-select";
import { Button } from "@dariah-eric/ui/button";
import { FieldError, Label } from "@dariah-eric/ui/field";
import { Input } from "@dariah-eric/ui/input";
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from "@dariah-eric/ui/modal";
import { TextField } from "@dariah-eric/ui/text-field";
import type { AsyncOption, AsyncOptionsFetchPageParams } from "@dariah-eric/ui/use-async-options";
import { useExtracted } from "next-intl";
import { type ReactNode, useState } from "react";

async function fetchSshocActorOptionsPage(
	params: Readonly<AsyncOptionsFetchPageParams>,
): Promise<{ items: Array<AsyncOption>; total: number }> {
	const searchParams = new URLSearchParams({
		limit: String(params.limit),
		offset: String(params.offset),
	});

	if (params.q !== "") {
		searchParams.set("q", params.q);
	}

	const response = await fetch(`/api/sshoc-actors/options?${searchParams.toString()}`, {
		signal: params.signal,
	});

	if (!response.ok) {
		// The picker shows its own, translated message for an error without one.
		throw new Error("");
	}

	return (await response.json()) as { items: Array<AsyncOption>; total: number };
}

interface SshocActorIdFieldProps {
	defaultValue: number | null | undefined;
}

/**
 * The id of an organisational unit in the SSHOC marketplace. It can always be entered as a number;
 * searching the marketplace by name fills it in, and is not needed to save the form.
 */
export function SshocActorIdField(props: Readonly<SshocActorIdFieldProps>): ReactNode {
	const { defaultValue } = props;

	const t = useExtracted();

	const [value, setValue] = useState(defaultValue != null ? String(defaultValue) : "");
	const [isOpen, setIsOpen] = useState(false);
	const [selected, setSelected] = useState<AsyncOption | null>(null);

	function handleOpenChange(isOpen: boolean) {
		setIsOpen(isOpen);
		setSelected(null);
	}

	return (
		<div className="flex flex-col items-start gap-y-2">
			<TextField
				className="inline-full"
				name="sshocMarketplaceActorId"
				onChange={setValue}
				type="number"
				value={value}
			>
				<Label>{t("SSHOC actor ID")}</Label>
				<Input />
				<FieldError />
			</TextField>

			<Button
				intent="outline"
				onPress={() => {
					handleOpenChange(true);
				}}
				size="sm"
				type="button"
			>
				{t("Search by name")}
			</Button>

			<ModalContent isOpen={isOpen} onOpenChange={handleOpenChange} size="lg">
				<ModalHeader
					description={t("Find an organisation in the SSHOC marketplace to fill in its ID.")}
					title={t("Search the SSHOC marketplace")}
				/>
				<ModalBody>
					<AsyncSelect
						aria-label={t("Organisation")}
						fetchPage={fetchSshocActorOptionsPage}
						initialItems={[]}
						initialTotal={0}
						label={t("Organisation")}
						loadOnMount={true}
						onSelect={setSelected}
						placeholder={t("Search for an organisation…")}
						selectedItem={selected}
					/>
				</ModalBody>
				<ModalFooter>
					<Button
						intent="outline"
						onPress={() => {
							handleOpenChange(false);
						}}
						type="button"
					>
						{t("Cancel")}
					</Button>
					<Button
						isDisabled={selected == null}
						onPress={() => {
							if (selected == null) {
								return;
							}
							setValue(selected.id);
							handleOpenChange(false);
						}}
						type="button"
					>
						{t("Use this ID")}
					</Button>
				</ModalFooter>
			</ModalContent>
		</div>
	);
}
