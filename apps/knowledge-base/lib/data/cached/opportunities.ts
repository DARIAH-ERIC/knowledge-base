import { cache } from "react";

import {
	getOpportunitiesForAdmin as _getOpportunitiesForAdmin,
	getOpportunityById as _getOpportunityById,
} from "@/lib/data/opportunities";

export const getOpportunityById = cache(_getOpportunityById);
export const getOpportunitiesForAdmin = cache(_getOpportunitiesForAdmin);
