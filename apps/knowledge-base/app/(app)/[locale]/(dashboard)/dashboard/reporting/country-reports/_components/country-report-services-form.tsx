"use client";

import { createActionStateInitial } from "@dariah-eric/next-lib/actions";
import { Button } from "@dariah-eric/ui/button";
import { Checkbox } from "@dariah-eric/ui/checkbox";
import { FieldError, Label } from "@dariah-eric/ui/field";
import { Form } from "@dariah-eric/ui/form";
import { FormStatus } from "@dariah-eric/ui/form-status";
import { Input } from "@dariah-eric/ui/input";
import { NumberField } from "@dariah-eric/ui/number-field";
import { ProgressCircle } from "@dariah-eric/ui/progress-circle";
import {
	SearchableSelect,
	SearchableSelectContent,
	SearchableSelectInput,
	SearchableSelectItem,
} from "@dariah-eric/ui/searchable-select";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@dariah-eric/ui/select";
import { useExtracted } from "next-intl";
import { Fragment, type ReactNode, useActionState, useState } from "react";

import { ActionForm } from "@/app/(app)/[locale]/(dashboard)/dashboard/_components/action-form";
import { maxResourceIntensiveServices } from "@/app/(app)/[locale]/(dashboard)/dashboard/reporting/country-reports/_lib/resource-intensive-services";
import type {
	AvailableReportService,
	ReportServiceWithKpis,
	ServiceKpiCategory,
} from "@/lib/data/report-services";
import { countFormatOptions } from "@/lib/number-format-options";
import type { ServerAction } from "@/lib/server/create-server-action";

/** Id linking the per-service inputs (rendered inside service cards) to the single Save form. */
const KPI_FORM_ID = "country-report-service-kpis-form";

function formatKpi(kpi: string): string {
	return kpi.replaceAll("_", " ").replaceAll(/\b\w/g, (c) => c.toUpperCase());
}

interface CountryReportServicesFormProps {
	reportId: string;
	services: Array<ReportServiceWithKpis>;
	availableServices: Array<AvailableReportService>;
	kpiCategories: ReadonlyArray<ServiceKpiCategory>;
	saveKpisAction: ServerAction;
	addAction: ServerAction;
	deleteAction: ServerAction;
}

export function CountryReportServicesForm(
	props: Readonly<CountryReportServicesFormProps>,
): ReactNode {
	const {
		reportId,
		services,
		availableServices,
		kpiCategories,
		saveKpisAction,
		addAction,
		deleteAction,
	} = props;

	const t = useExtracted();
	const [saveState, saveAction, isSaving] = useActionState(
		saveKpisAction,
		createActionStateInitial(),
	);
	const [resourceIntensiveIds, setResourceIntensiveIds] = useState<ReadonlySet<string>>(
		() =>
			new Set(
				services.filter((service) => !service.isCore && service.isImportant).map((s) => s.id),
			),
	);
	// Count only services still in the report: a removed service may linger in the state.
	const resourceIntensiveCount = services.filter(
		(service) => !service.isCore && resourceIntensiveIds.has(service.id),
	).length;
	const isResourceIntensiveLimitReached = resourceIntensiveCount >= maxResourceIntensiveServices;

	function setResourceIntensive(serviceId: string, isSelected: boolean): void {
		setResourceIntensiveIds((current) => {
			const next = new Set(current);
			if (isSelected) {
				next.add(serviceId);
			} else {
				next.delete(serviceId);
			}
			return next;
		});
	}

	return (
		<div className="flex flex-col gap-y-10">
			<div className="flex flex-col gap-y-2">
				<h2 className="text-sm font-semibold text-fg">{t("Services")}</h2>
				<p className="text-sm text-muted-fg max-inline-md">
					{t(
						"The services this report covers. Add the relevant metrics per service — you only need to fill in the numbers you have.",
					)}
				</p>
				<p className="text-sm text-muted-fg max-inline-md">
					{t(
						"Small, medium and large services are counted by their number of visits. Mark a service as resource-intensive when it matters, for example because of the investment in it, but does not track visits or does not reach the large threshold.",
					)}
				</p>
				<p className="text-sm text-muted-fg max-inline-md">
					{t(
						"Generally, national consortia declare one resource-intensive service per year, and at most {count}. If you declare a second one, please explain why in the comment section below.",
						{ count: String(maxResourceIntensiveServices) },
					)}
				</p>
			</div>

			{services.length > 0 ? (
				<ul className="flex flex-col gap-y-4">
					{services.map((service) => (
						<li key={service.membershipId}>
							<ServiceCard
								deleteAction={deleteAction}
								isResourceIntensive={resourceIntensiveIds.has(service.id)}
								isResourceIntensiveDisabled={
									isResourceIntensiveLimitReached && !resourceIntensiveIds.has(service.id)
								}
								kpiCategories={kpiCategories}
								onResourceIntensiveChange={(isSelected) => {
									setResourceIntensive(service.id, isSelected);
								}}
								reportId={reportId}
								service={service}
							/>
						</li>
					))}
				</ul>
			) : (
				<p className="text-sm text-muted-fg">{t("No services added yet.")}</p>
			)}

			{services.length > 0 && (
				// The KPI inputs live inside the service cards and link to this form by id, avoiding
				// nested forms around each card's remove action.
				<Form
					action={saveAction}
					className="flex flex-col gap-y-3"
					id={KPI_FORM_ID}
					state={saveState}
				>
					<input name="id" type="hidden" value={reportId} />
					<Button className="self-start" isPending={isSaving} type="submit">
						{isSaving ? (
							<Fragment>
								<ProgressCircle aria-label={t("Saving...")} isIndeterminate={true} />
								<span aria-hidden={true}>{t("Saving...")}</span>
							</Fragment>
						) : (
							t("Save services")
						)}
					</Button>
					<FormStatus className="self-start" state={saveState} />
				</Form>
			)}

			<div className="flex flex-col gap-y-6 border-bs border-border pbs-8">
				<AddExistingServiceForm
					addAction={addAction}
					availableServices={availableServices}
					reportId={reportId}
				/>
			</div>
		</div>
	);
}

interface ServiceCardProps {
	service: ReportServiceWithKpis;
	reportId: string;
	kpiCategories: ReadonlyArray<ServiceKpiCategory>;
	deleteAction: ServerAction;
	isResourceIntensive: boolean;
	/** Set once the report has the maximum number of resource-intensive services. */
	isResourceIntensiveDisabled: boolean;
	onResourceIntensiveChange: (isSelected: boolean) => void;
}

interface MetricRow {
	kpi: ServiceKpiCategory;
	value: string;
}

function ServiceCard(props: Readonly<ServiceCardProps>): ReactNode {
	const {
		service,
		reportId,
		kpiCategories,
		deleteAction,
		isResourceIntensive,
		isResourceIntensiveDisabled,
		onResourceIntensiveChange,
	} = props;

	const t = useExtracted();
	const [metrics, setMetrics] = useState<Array<MetricRow>>(() =>
		service.kpis.map((kpi) => {
			return { kpi: kpi.kpi, value: String(kpi.value) };
		}),
	);

	const used = new Set(metrics.map((metric) => metric.kpi));
	const remaining = kpiCategories.filter((category) => !used.has(category));

	function addMetric(kpi: ServiceKpiCategory): void {
		setMetrics((current) => [...current, { kpi, value: "" }]);
	}

	function removeMetric(kpi: ServiceKpiCategory): void {
		setMetrics((current) => current.filter((metric) => metric.kpi !== kpi));
	}

	function setValue(kpi: ServiceKpiCategory, value: string): void {
		setMetrics((current) =>
			current.map((metric) => (metric.kpi === kpi ? { ...metric, value } : metric)),
		);
	}

	return (
		<div className="flex flex-col gap-y-4 rounded-md border border-border p-4">
			<div className="flex items-start justify-between gap-x-4">
				<p className="text-sm font-medium text-fg">{service.name}</p>
				<ActionForm action={deleteAction}>
					{(isPending) => (
						<Fragment>
							<input name="membershipId" type="hidden" value={service.membershipId} />
							<input name="countryReportId" type="hidden" value={reportId} />
							<Button
								isPending={isPending}
								className="text-danger hover:bg-danger/10 hover:text-danger"
								intent="plain"
								size="sm"
								type="submit"
							>
								{t("Remove service")}
							</Button>
						</Fragment>
					)}
				</ActionForm>
			</div>

			{service.isCore ? (
				<p className="text-sm text-muted-fg">
					{t("Core service: counted with the core service amount.")}
				</p>
			) : (
				<Fragment>
					<Checkbox
						isDisabled={isResourceIntensiveDisabled}
						isSelected={isResourceIntensive}
						onChange={onResourceIntensiveChange}
					>
						{t("Resource-intensive service")}
					</Checkbox>
					{isResourceIntensive && (
						<input form={KPI_FORM_ID} name={`important.${service.id}`} type="hidden" value="on" />
					)}
				</Fragment>
			)}

			{metrics.length > 0 && (
				<ul className="flex flex-col gap-y-2">
					{metrics.map((metric) => (
						<li key={metric.kpi} className="flex items-center gap-x-3">
							<label
								className="shrink-0 text-sm text-fg inline-40"
								htmlFor={`${service.id}-${metric.kpi}`}
								id={`${service.id}-${metric.kpi}-label`}
							>
								{formatKpi(metric.kpi)}
							</label>
							<NumberField
								aria-labelledby={`${service.id}-${metric.kpi}-label`}
								className="shrink-0 inline-40"
								form={KPI_FORM_ID}
								formatOptions={countFormatOptions}
								id={`${service.id}-${metric.kpi}`}
								minValue={0}
								name={`kpis.${service.id}.${metric.kpi}`}
								onChange={(value) => {
									setValue(metric.kpi, Number.isNaN(value) ? "" : String(value));
								}}
								value={metric.value === "" ? Number.NaN : Number(metric.value)}
							>
								<Input />
							</NumberField>
							<Button
								intent="plain"
								onPress={() => {
									removeMetric(metric.kpi);
								}}
								size="sm"
							>
								{t("Remove")}
							</Button>
						</li>
					))}
				</ul>
			)}

			{remaining.length > 0 && (
				<Select
					aria-label={t("Add metric")}
					onChange={(key) => {
						if (key != null) {
							addMetric(String(key) as ServiceKpiCategory);
						}
					}}
					placeholder={t("Add metric")}
					value={null}
				>
					<SelectTrigger className="max-inline-3xs" />
					<SelectContent>
						{remaining.map((category) => (
							<SelectItem key={category} id={category}>
								{formatKpi(category)}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			)}
		</div>
	);
}

interface AddExistingServiceFormProps {
	reportId: string;
	availableServices: Array<AvailableReportService>;
	addAction: ServerAction;
}

function AddExistingServiceForm(props: Readonly<AddExistingServiceFormProps>): ReactNode {
	const { reportId, availableServices, addAction } = props;

	const t = useExtracted();
	const [state, action, isPending] = useActionState(addAction, createActionStateInitial());
	const [selectedId, setSelectedId] = useState<string>("");

	if (availableServices.length === 0) {
		return null;
	}

	return (
		<section className="flex flex-col gap-y-3">
			<h3 className="text-sm font-semibold text-fg">{t("Add an existing service")}</h3>
			<Form
				action={action}
				className="flex flex-col gap-y-4 max-inline-sm"
				resetOnSuccess={true}
				state={state}
			>
				<input name="countryReportId" type="hidden" value={reportId} />

				<SearchableSelect
					isRequired={true}
					onChange={(key) => {
						setSelectedId(key == null ? "" : String(key));
					}}
					value={selectedId || null}
				>
					<Label>{t("Service")}</Label>
					<SearchableSelectInput placeholder={t("Search services...")} />
					<FieldError />
					<SearchableSelectContent>
						{availableServices.map((service) => (
							<SearchableSelectItem key={service.id} id={service.id} textValue={service.name}>
								{service.name}
							</SearchableSelectItem>
						))}
					</SearchableSelectContent>
				</SearchableSelect>
				<input name="serviceId" type="hidden" value={selectedId} />

				<Button className="self-start" isPending={isPending} type="submit">
					{isPending ? (
						<Fragment>
							<ProgressCircle aria-label={t("Adding...")} isIndeterminate={true} />
							<span aria-hidden={true}>{t("Adding...")}</span>
						</Fragment>
					) : (
						t("Add")
					)}
				</Button>

				<FormStatus className="self-start" state={state} />
			</Form>
		</section>
	);
}
