import { cache } from "react";

import {
	getAssets as _getAssets,
	getAssetsForAdmin as _getAssetsForAdmin,
} from "@/lib/data/assets";

export const getAssets = cache(_getAssets);
export const getAssetsForAdmin = cache(_getAssetsForAdmin);
