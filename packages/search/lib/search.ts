import type {
	Condition,
	Fields,
	FilterBuilder,
	QueryField,
	SortField,
} from "@acdh-oeaw/typesense-lib";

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

export interface SearchCollectionParams<TFields extends Fields> {
	query: string;
	page?: number;
	perPage?: number;
	/** All text fields by default. */
	queryBy?: Array<QueryField<TFields>>;
	sortBy?: Array<SearchSort<SortField<TFields>>>;
	/** Values which cannot be escaped, because they contain a backtick, result in an error. */
	filterBy?: (f: FilterBuilder<TFields>) => Condition;
}
