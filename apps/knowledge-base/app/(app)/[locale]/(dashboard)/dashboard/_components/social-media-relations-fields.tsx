"use client";

import { socialMediaTypesEnum } from "@dariah-eric/database/schema";
import { type ActionState, createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { AsyncListSelect } from "@dariah-eric/ui/async-list-select";
import { Button } from "@dariah-eric/ui/button";
import { DatePicker, DatePickerTrigger } from "@dariah-eric/ui/date-picker";
import { FieldError, Label } from "@dariah-eric/ui/field";
import { Form } from "@dariah-eric/ui/form";
import { FormStatus } from "@dariah-eric/ui/form-status";
import { GridListDescription, GridListLabel } from "@dariah-eric/ui/grid-list";
import { Input } from "@dariah-eric/ui/input";
import {
	ModalBody,
	ModalClose,
	ModalContent,
	ModalFooter,
	ModalHeader,
} from "@dariah-eric/ui/modal";
import { Note } from "@dariah-eric/ui/note";
import { ProgressCircle } from "@dariah-eric/ui/progress-circle";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@dariah-eric/ui/select";
import { TextField } from "@dariah-eric/ui/text-field";
import type { AsyncOption, AsyncOptionsFetchPageParams } from "@dariah-eric/ui/use-async-options";
import { ArrowTopRightOnSquareIcon } from "@heroicons/react/16/solid";
import { PlusIcon } from "@heroicons/react/20/solid";
import { parseDate } from "@internationalized/date";
import { useExtracted } from "next-intl";
import { Fragment, type ReactNode, useState, useTransition } from "react";

import { ActionErrorAlert } from "@/app/(app)/[locale]/(dashboard)/dashboard/_components/action-error-alert";
import { FormSection } from "@/app/(app)/[locale]/(dashboard)/dashboard/_components/form-section";
import {
	type CreatedSocialMedia,
	createSocialMediaAction,
} from "@/app/(app)/[locale]/(dashboard)/dashboard/_lib/create-social-media.action";
import { deleteLinkedSocialMediaAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/_lib/delete-linked-social-media.action";
import { updateLinkedSocialMediaAction } from "@/app/(app)/[locale]/(dashboard)/dashboard/_lib/update-linked-social-media.action";
import type { EditableSocialMediaRecord, SelectedSocialMediaItem } from "@/lib/data/social-media";
import { LocaleLink } from "@/lib/navigation/navigation";
import { runAction } from "@/lib/run-action";
import { getSocialMediaTypeLabel } from "@/lib/social-media-type-label";

/** Social media options carry a human-readable `type` label, shown as the tag suffix. */
type SocialMediaOption = AsyncOption & SelectedSocialMediaItem;

function describeRecord(type: string, url: string): string {
	return `${getSocialMediaTypeLabel(type)} · ${url}`;
}

function getText(formData: FormData, name: string): string {
	const value = formData.get(name);
	return typeof value === "string" ? value.trim() : "";
}

/** The values which were just saved, so the list and a second edit show them. */
function getSubmittedRecord(formData: FormData): EditableSocialMediaRecord {
	return {
		name: getText(formData, "name"),
		url: getText(formData, "url"),
		type: getText(formData, "type") as EditableSocialMediaRecord["type"],
		durationStart: getText(formData, "duration.start") || null,
		durationEnd: getText(formData, "duration.end") || null,
	};
}

async function fetchSocialMediaOptionsPage(
	params: Readonly<AsyncOptionsFetchPageParams>,
): Promise<{ items: Array<SocialMediaOption>; total: number }> {
	const searchParams = new URLSearchParams({
		limit: String(params.limit),
		offset: String(params.offset),
	});

	if (params.q !== "") {
		searchParams.set("q", params.q);
	}

	const response = await fetch(`/api/social-media/options?${searchParams.toString()}`, {
		signal: params.signal,
	});

	if (!response.ok) {
		throw new Error("Failed to load social media options.");
	}

	return (await response.json()) as { items: Array<SocialMediaOption>; total: number };
}

interface SocialMediaRecordFieldsProps {
	record?: EditableSocialMediaRecord;
}

function SocialMediaRecordFields(props: Readonly<SocialMediaRecordFieldsProps>): ReactNode {
	const { record } = props;

	const t = useExtracted();

	return (
		<Fragment>
			<TextField defaultValue={record?.name} isRequired={true} name="name">
				<Label>{t("Name")}</Label>
				<Input />
				<FieldError />
			</TextField>

			<TextField defaultValue={record?.url} isRequired={true} name="url">
				<Label>{t("URL")}</Label>
				<Input placeholder="https://" />
				<FieldError />
			</TextField>

			<Select defaultValue={record?.type} isRequired={true} name="type">
				<Label>{t("Type")}</Label>
				<SelectTrigger />
				<FieldError />
				<SelectContent>
					{socialMediaTypesEnum.map((type) => (
						<SelectItem key={type} id={type}>
							{type}
						</SelectItem>
					))}
				</SelectContent>
			</Select>

			<DatePicker
				defaultValue={record?.durationStart != null ? parseDate(record.durationStart) : null}
				granularity="day"
				name="duration.start"
			>
				<Label>{t("Start date (optional)")}</Label>
				<DatePickerTrigger />
			</DatePicker>

			<DatePicker
				defaultValue={record?.durationEnd != null ? parseDate(record.durationEnd) : null}
				granularity="day"
				name="duration.end"
			>
				<Label>{t("End date (optional)")}</Label>
				<DatePickerTrigger />
				<FieldError />
			</DatePicker>
		</Fragment>
	);
}

interface EditSocialMediaDialogProps {
	item: SocialMediaOption & { editableRecord: EditableSocialMediaRecord };
	onClose: () => void;
	onSaved: (record: EditableSocialMediaRecord) => void;
}

/** Mounted only while open, so every record starts with its own values and no earlier error. */
function EditSocialMediaDialog(props: Readonly<EditSocialMediaDialogProps>): ReactNode {
	const { item, onClose, onSaved } = props;

	const t = useExtracted();
	const [state, setState] = useState<ActionState>(() => createActionStateInitial());
	const [isPending, startTransition] = useTransition();

	function handleSave(formData: FormData) {
		startTransition(async () => {
			const result = await updateLinkedSocialMediaAction(state, formData);
			setState(result);
			if (result.status === "success") {
				onSaved(getSubmittedRecord(formData));
				onClose();
			}
		});
	}

	return (
		<ModalContent
			isOpen={true}
			onOpenChange={(open) => {
				if (!open && !isPending) {
					onClose();
				}
			}}
		>
			<Form action={handleSave} state={state}>
				<ModalHeader
					description={t(
						"Changes are published right away, everywhere this account is shown. They are not part of the draft.",
					)}
					title={t("Edit social media")}
				/>
				<ModalBody className="flex flex-col gap-y-4">
					<SocialMediaRecordFields record={item.editableRecord} />
					<input name="id" type="hidden" value={item.id} />
				</ModalBody>
				<ModalFooter>
					<ModalClose isDisabled={isPending}>{t("Cancel")}</ModalClose>
					<Button isPending={isPending} type="submit">
						{isPending ? (
							<Fragment>
								<ProgressCircle aria-label={t("Saving...")} isIndeterminate={true} />
								<span aria-hidden={true}>{t("Saving...")}</span>
							</Fragment>
						) : (
							t("Save")
						)}
					</Button>
				</ModalFooter>
				<FormStatus className="px-6 pbe-4" state={state} />
			</Form>
		</ModalContent>
	);
}

interface DeleteSocialMediaDialogProps {
	item: SocialMediaOption;
	onClose: () => void;
	onDeleted: () => void;
}

function DeleteSocialMediaDialog(props: Readonly<DeleteSocialMediaDialogProps>): ReactNode {
	const { item, onClose, onDeleted } = props;

	const t = useExtracted();
	const [error, setError] = useState<string | null>(null);
	const [isPending, startTransition] = useTransition();

	return (
		<ModalContent
			isOpen={true}
			onOpenChange={(open) => {
				if (!open && !isPending) {
					onClose();
				}
			}}
		>
			<ModalHeader
				description={t(
					'"{name}" is deleted right away and removed everywhere it is shown, including published pages. This cannot be undone. To only remove it from this form, use the remove button in the list.',
					{ name: item.name },
				)}
				title={t("Delete social media")}
			/>
			{error != null ? (
				<div className="px-6 pbe-2">
					<ActionErrorAlert message={error} />
				</div>
			) : null}
			<ModalFooter>
				<ModalClose isDisabled={isPending}>{t("Cancel")}</ModalClose>
				<Button
					intent="danger"
					isPending={isPending}
					onPress={() => {
						startTransition(async () => {
							const message = await runAction(
								() => deleteLinkedSocialMediaAction(item.id),
								t("Could not delete the social media account."),
							);
							setError(message);
							if (message == null) {
								onDeleted();
								onClose();
							}
						});
					}}
				>
					{t("Delete")}
				</Button>
			</ModalFooter>
		</ModalContent>
	);
}

interface SocialMediaRelationsFieldsProps {
	/** Whether the user may create records. */
	canCreateRecords?: boolean;
	/**
	 * Whether to link to the pages of the records, which are limited to administrators. Other users
	 * edit and delete the items with an `editableRecord` in a dialog instead.
	 */
	canManageRecords?: boolean;
	description: string;
	initialSocialMediaIds?: Array<string>;
	initialSocialMediaItems: Array<SocialMediaOption>;
	initialSocialMediaTotal: number;
	selectedSocialMediaItems?: Array<SocialMediaOption>;
}

export function SocialMediaRelationsFields(
	props: Readonly<SocialMediaRelationsFieldsProps>,
): ReactNode {
	const {
		canCreateRecords = true,
		canManageRecords = true,
		description,
		initialSocialMediaIds,
		initialSocialMediaItems,
		initialSocialMediaTotal,
		selectedSocialMediaItems,
	} = props;

	const t = useExtracted();

	const [selectedSocialMediaIds, setSelectedSocialMediaIds] = useState<Array<string>>(
		initialSocialMediaIds ?? [],
	);
	const [localSocialMediaItems, setLocalSocialMediaItems] = useState<Array<SocialMediaOption>>(
		() => selectedSocialMediaItems ?? [],
	);
	/** Ids of social media created from the dialog, which exist already but are not linked yet. */
	const [createdSocialMediaIds, setCreatedSocialMediaIds] = useState<Array<string>>([]);
	const [isCreateSocialMediaOpen, setIsCreateSocialMediaOpen] = useState(false);
	const [createSocialMediaFormKey, setCreateSocialMediaFormKey] = useState(0);
	const [createSocialMediaState, setCreateSocialMediaState] = useState<
		ActionState<CreatedSocialMedia>
	>(() => createActionStateInitial());
	const [isCreateSocialMediaPending, startCreateSocialMediaTransition] = useTransition();
	const [openDialog, setOpenDialog] = useState<{ type: "edit" | "delete"; id: string } | null>(
		null,
	);
	/** Ids of deleted social media, whose links are gone already, unlike links which were removed. */
	const [deletedSocialMediaIds, setDeletedSocialMediaIds] = useState<Array<string>>([]);

	/** Links are only persisted with the surrounding form, order included. */
	const initialIds = (initialSocialMediaIds ?? []).filter(
		(id) => !deletedSocialMediaIds.includes(id),
	);
	const hasUnsavedChanges =
		selectedSocialMediaIds.length !== initialIds.length ||
		selectedSocialMediaIds.some((id, index) => id !== initialIds[index]);
	const hasUnlinkedCreatedSocialMedia = selectedSocialMediaIds.some((id) =>
		createdSocialMediaIds.includes(id),
	);

	function handleCreateSocialMedia(formData: FormData) {
		startCreateSocialMediaTransition(async () => {
			const result = await createSocialMediaAction(createSocialMediaState, formData);
			setCreateSocialMediaState(result);
			if (result.status === "success") {
				setLocalSocialMediaItems((prev) => [
					...prev,
					{
						description: describeRecord(result.data.type.type, result.data.url),
						id: result.data.id,
						name: result.data.name,
						type: getSocialMediaTypeLabel(result.data.type.type),
					},
				]);
				setSelectedSocialMediaIds((prev) => [...prev, result.data.id]);
				setCreatedSocialMediaIds((prev) => [...prev, result.data.id]);
				setIsCreateSocialMediaOpen(false);
				setCreateSocialMediaFormKey((prev) => prev + 1);
			}
		});
	}

	const localItemById = new Map(localSocialMediaItems.map((item) => [item.id, item] as const));
	/** A record created here becomes editable once saved with the form, which refreshes the props. */
	const savedRecordById = new Map(
		(selectedSocialMediaItems ?? []).map((item) => [item.id, item.editableRecord] as const),
	);
	const editableItemById = new Map(
		canManageRecords
			? []
			: localSocialMediaItems.flatMap((item) => {
					const editableRecord = item.editableRecord ?? savedRecordById.get(item.id);
					return editableRecord != null ? [[item.id, { ...item, editableRecord }] as const] : [];
				}),
	);
	const dialogItem = openDialog != null ? editableItemById.get(openDialog.id) : undefined;

	function closeDialog() {
		setOpenDialog(null);
	}

	return (
		<FormSection description={description} title={t("Social media")}>
			<AsyncListSelect
				addLabel={t("Add social media")}
				aria-label={t("Social media")}
				emptySelectionMessage={t("No social media linked")}
				fetchPage={fetchSocialMediaOptionsPage}
				initialItems={initialSocialMediaItems}
				initialTotal={initialSocialMediaTotal}
				isOrderable={true}
				onChange={setSelectedSocialMediaIds}
				renderSelectedItem={(selectedItem) => {
					// The list prefers its own options, which hold the values from before an edit.
					const item = localItemById.get(selectedItem.id) ?? selectedItem;

					return (
						<Fragment>
							<GridListLabel className="truncate">{item.name}</GridListLabel>
							{item.description != null && item.description !== "" ? (
								<GridListDescription className="truncate">{item.description}</GridListDescription>
							) : null}
							{canManageRecords ? (
								<LocaleLink
									className="mbs-1 inline-flex items-center gap-x-1 text-xs text-muted-fg inline-fit hover:text-fg hover:underline"
									href={`/dashboard/administrator/social-media/${item.id}/edit`}
									rel="noreferrer"
									target="_blank"
								>
									<ArrowTopRightOnSquareIcon className="block-3.5 inline-3.5" />
									{t("Open record")}
								</LocaleLink>
							) : null}
							{editableItemById.has(item.id) ? (
								<div className="mbs-1 flex gap-x-2">
									<Button
										aria-label={t("Edit {name}", { name: item.name })}
										intent="outline"
										onPress={() => {
											setOpenDialog({ type: "edit", id: item.id });
										}}
										size="xs"
									>
										{t("Edit")}
									</Button>
									<Button
										aria-label={t("Delete {name}", { name: item.name })}
										intent="outline"
										onPress={() => {
											setOpenDialog({ type: "delete", id: item.id });
										}}
										size="xs"
									>
										{t("Delete")}
									</Button>
								</div>
							) : null}
						</Fragment>
					);
				}}
				selectedItems={localSocialMediaItems}
				value={selectedSocialMediaIds}
			/>
			{canCreateRecords ? (
				<Button
					className="self-start"
					intent="outline"
					onPress={() => {
						setIsCreateSocialMediaOpen(true);
					}}
				>
					<PlusIcon />
					{t("Create social media")}
				</Button>
			) : null}
			{hasUnsavedChanges ? (
				<Note intent="info" role="status">
					{hasUnlinkedCreatedSocialMedia
						? t(
								"New social media entries are created right away, but are only linked once you save the form.",
							)
						: t("Social media links are saved together with the form. Save to keep these changes.")}
				</Note>
			) : null}
			{selectedSocialMediaIds.map((id, index) => (
				<input key={id} name={`socialMediaIds.${String(index)}`} type="hidden" value={id} />
			))}
			<ModalContent
				isOpen={isCreateSocialMediaOpen}
				onOpenChange={(open) => {
					setIsCreateSocialMediaOpen(open);
					if (!open) {
						setCreateSocialMediaFormKey((prev) => prev + 1);
					}
				}}
			>
				<Form
					key={createSocialMediaFormKey}
					action={handleCreateSocialMedia}
					state={createSocialMediaState}
				>
					<ModalHeader
						description={t("Fill in the details for the new social media entry.")}
						title={t("Create social media")}
					/>
					<ModalBody className="flex flex-col gap-y-4">
						<SocialMediaRecordFields />
					</ModalBody>
					<ModalFooter>
						<ModalClose>{t("Cancel")}</ModalClose>
						<Button isPending={isCreateSocialMediaPending} type="submit">
							{isCreateSocialMediaPending ? (
								<Fragment>
									<ProgressCircle aria-label={t("Saving...")} isIndeterminate={true} />
									<span aria-hidden={true}>{t("Saving...")}</span>
								</Fragment>
							) : (
								t("Create")
							)}
						</Button>
					</ModalFooter>
					<FormStatus className="px-6 pbe-4" state={createSocialMediaState} />
				</Form>
			</ModalContent>
			{openDialog?.type === "edit" && dialogItem != null ? (
				<EditSocialMediaDialog
					item={dialogItem}
					onClose={closeDialog}
					onSaved={(record) => {
						setLocalSocialMediaItems((prev) =>
							prev.map((item) =>
								item.id === dialogItem.id
									? {
											...item,
											name: record.name,
											description: describeRecord(record.type, record.url),
											type: getSocialMediaTypeLabel(record.type),
											editableRecord: record,
										}
									: item,
							),
						);
					}}
				/>
			) : null}
			{openDialog?.type === "delete" && dialogItem != null ? (
				<DeleteSocialMediaDialog
					item={dialogItem}
					onClose={closeDialog}
					onDeleted={() => {
						const { id } = dialogItem;
						setDeletedSocialMediaIds((prev) => [...prev, id]);
						setSelectedSocialMediaIds((prev) => prev.filter((selectedId) => selectedId !== id));
						setLocalSocialMediaItems((prev) => prev.filter((item) => item.id !== id));
					}}
				/>
			) : null}
		</FormSection>
	);
}
