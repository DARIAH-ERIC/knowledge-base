import { cache } from "react";

import { getInternalPagesForAdmin as _getInternalPagesForAdmin } from "@/lib/data/internal-pages";

export const getInternalPagesForAdmin = cache(_getInternalPagesForAdmin);
