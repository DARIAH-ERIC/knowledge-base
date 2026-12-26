import { cache } from "react";

import {
	getEventById as _getEventById,
	getEventsForAdmin as _getEventsForAdmin,
} from "@/lib/data/events";

export const getEventById = cache(_getEventById);
export const getEventsForAdmin = cache(_getEventsForAdmin);
