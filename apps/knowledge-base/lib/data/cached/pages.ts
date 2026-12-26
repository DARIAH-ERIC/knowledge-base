import { cache } from "react";

import {
	getPageById as _getPageById,
	getPagesForAdmin as _getPagesForAdmin,
} from "@/lib/data/pages";

export const getPageById = cache(_getPageById);
export const getPagesForAdmin = cache(_getPagesForAdmin);
