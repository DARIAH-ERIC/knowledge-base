import { cache } from "react";

import {
	getFundingCallById as _getFundingCallById,
	getFundingCallsForAdmin as _getFundingCallsForAdmin,
} from "@/lib/data/funding-calls";

export const getFundingCallById = cache(_getFundingCallById);
export const getFundingCallsForAdmin = cache(_getFundingCallsForAdmin);
