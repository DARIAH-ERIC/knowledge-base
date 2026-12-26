import { cache } from "react";

import {
	getImpactCaseStudiesForAdmin as _getImpactCaseStudiesForAdmin,
	getImpactCaseStudyById as _getImpactCaseStudyById,
} from "@/lib/data/impact-case-studies";

export const getImpactCaseStudiesForAdmin = cache(_getImpactCaseStudiesForAdmin);
export const getImpactCaseStudyById = cache(_getImpactCaseStudyById);
