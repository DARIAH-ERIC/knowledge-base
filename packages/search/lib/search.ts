export interface SearchSort<Field extends string> {
	field: Field;
	direction: "asc" | "desc";
}

export interface SearchItem<Document> {
	document: Document;
}

export interface SearchPagination {
	page: number;
	perPage: number;
	total: number;
	totalPages: number;
}

export interface SearchResult<Document> {
	items: Array<SearchItem<Document>>;
	pagination: SearchPagination;
}

export interface SearchCollectionParams<QueryField extends string, SortField extends string> {
	query: string;
	page?: number;
	perPage?: number;
	/** All text fields by default. */
	queryBy?: Array<QueryField>;
	sortBy?: Array<SearchSort<SortField>>;
	/** Sent as it is, so values must be escaped with backticks. */
	filterBy?: string;
}
