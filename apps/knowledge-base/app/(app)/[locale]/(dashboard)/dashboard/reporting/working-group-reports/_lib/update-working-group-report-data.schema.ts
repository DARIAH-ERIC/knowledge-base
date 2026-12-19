import * as v from "valibot";

const count = v.optional(v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(0)));

export const UpdateWorkingGroupReportDataActionInputSchema = v.pipe(
	v.object({
		id: v.pipe(v.string(), v.uuid()),
		numberOfMembers: count,
		numberOfWomen: count,
		numberOfMen: count,
	}),
	v.forward(
		v.check(
			(input) =>
				(input.numberOfWomen == null && input.numberOfMen == null) || input.numberOfMembers != null,
			"Enter the number of members to record numbers of women and men.",
		),
		["numberOfMembers"],
	),
	v.forward(
		v.check(
			(input) =>
				input.numberOfMembers == null ||
				(input.numberOfWomen ?? 0) + (input.numberOfMen ?? 0) <= input.numberOfMembers,
			"Women and men together cannot exceed the number of members.",
		),
		["numberOfMembers"],
	),
);
