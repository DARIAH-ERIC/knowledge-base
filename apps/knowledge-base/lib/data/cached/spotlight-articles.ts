import { cache } from "react";

import {
	getSpotlightArticleById as _getSpotlightArticleById,
	getSpotlightArticlesForAdmin as _getSpotlightArticlesForAdmin,
} from "@/lib/data/spotlight-articles";

export const getSpotlightArticleById = cache(_getSpotlightArticleById);
export const getSpotlightArticlesForAdmin = cache(_getSpotlightArticlesForAdmin);
