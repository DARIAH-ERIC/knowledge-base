import { cache } from "react";

import {
	getDocumentationPageById as _getDocumentationPageById,
	getDocumentationPagesForAdmin as _getDocumentationPagesForAdmin,
} from "@/lib/data/documentation-pages";

export const getDocumentationPageById = cache(_getDocumentationPageById);
export const getDocumentationPagesForAdmin = cache(_getDocumentationPagesForAdmin);
