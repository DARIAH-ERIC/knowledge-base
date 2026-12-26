"use server";

import { getFormDataValues, log } from "@acdh-oeaw/lib";
import {
	type GetValidationErrors,
	createActionStateError,
	createActionStateSuccess,
} from "@dariah-eric/next-lib/actions";
import { getExtracted, getLocale } from "next-intl/server";
import * as v from "valibot";

import { SendContactFormInputSchema } from "@/app/(app)/[locale]/(default)/contact/_lib/send-contact-form-email.schema";
import { email as emailService, reportingEmailAddress, sentOnBehalfOf } from "@/lib/email";
import { getIntlLanguage } from "@/lib/i18n/locales";
import { createServerAction } from "@/lib/server/create-server-action";

export const sendContactFormEmailAction = createServerAction<
	unknown,
	GetValidationErrors<typeof SendContactFormInputSchema>
>({ access: "public" }, async function sendContactFormEmailAction(state, formData) {
	const locale = await getLocale();
	const t = await getExtracted();

	const validation = await v.safeParseAsync(
		SendContactFormInputSchema,
		getFormDataValues(formData),
		{ lang: getIntlLanguage(locale) },
	);

	if (!validation.success) {
		const errors = v.flatten<typeof SendContactFormInputSchema>(validation.issues);

		return createActionStateError({
			message: errors.root ?? t("Invalid or missing fields."),
			validationErrors: errors.nested,
		});
	}

	const { email, message, name, subject } = validation.output;

	const result = await emailService.sendEmail({
		...sentOnBehalfOf({ email, name }),
		to: reportingEmailAddress,
		subject,
		text: message,
	});

	if (result.isErr()) {
		return createActionStateError({
			message: t("Failed to send message."),
		});
	}

	log.info(result.value);

	return createActionStateSuccess({ message: t("Successfully sent message.") });
});
