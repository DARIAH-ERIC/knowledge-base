import { describe, expect, it } from "vitest";

import { getClientAddress } from "./client-address";

describe("getClientAddress", () => {
	it.each([
		["192.0.2.1", "192.0.2.1"],
		["192.0.2.1, 198.51.100.1, 198.51.100.2", "192.0.2.1"],
		[" 2001:db8::1 ,198.51.100.1", "2001:db8::1"],
	])("returns the first address of %j", (value, expected) => {
		expect(getClientAddress(value)).toBe(expected);
	});

	it.each([[null], [undefined], [""], [" , 198.51.100.1"]])("returns null for %j", (value) => {
		expect(getClientAddress(value)).toBeNull();
	});
});
