import { cache } from "react";

import {
	getNewsForAdmin as _getNewsForAdmin,
	getNewsItemById as _getNewsItemById,
} from "@/lib/data/news";

export const getNewsForAdmin = cache(_getNewsForAdmin);
export const getNewsItemById = cache(_getNewsItemById);
