import * as v from "valibot";

import { SocialMediaUrlSchema } from "@/app/(app)/[locale]/(dashboard)/dashboard/_lib/social-media-url.schema";

export const CreateCountryReportSocialMediaActionInputSchema = v.object({
	countryReportId: v.pipe(v.string(), v.uuid()),
	name: v.pipe(v.string(), v.trim(), v.nonEmpty()),
	url: SocialMediaUrlSchema,
	typeId: v.pipe(v.string(), v.uuid()),
});
