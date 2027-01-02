export interface GenderBalance {
	women: number | null;
	men: number | null;
	/** Members not counted as women or men; `null` unless the member count and both counts are known. */
	otherOrNotDisclosed: number | null;
}

export function getGenderBalance(report: {
	numberOfMembers: number | null;
	numberOfWomen: number | null;
	numberOfMen: number | null;
}): GenderBalance {
	const { numberOfMembers, numberOfWomen, numberOfMen } = report;

	return {
		women: numberOfWomen,
		men: numberOfMen,
		otherOrNotDisclosed:
			numberOfMembers != null && numberOfWomen != null && numberOfMen != null
				? Math.max(numberOfMembers - numberOfWomen - numberOfMen, 0)
				: null,
	};
}

/** Share of the members, between 0 and 1, or `null` when it cannot be computed. */
export function getShareOfMembers(
	count: number | null,
	numberOfMembers: number | null,
): number | null {
	if (count == null || numberOfMembers == null || numberOfMembers === 0) {
		return null;
	}

	return count / numberOfMembers;
}
