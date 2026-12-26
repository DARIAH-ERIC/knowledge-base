import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExpiringTokenBucket } from "./index";

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("ExpiringTokenBucket", () => {
	it("allows `max` attempts per window", () => {
		const bucket = new ExpiringTokenBucket<string>(2, 60);

		expect(bucket.consume("user", 1)).toBe(true);
		expect(bucket.consume("user", 1)).toBe(true);
		expect(bucket.consume("user", 1)).toBe(false);
		expect(bucket.check("user", 1)).toBe(false);
	});

	it("limits attempts again in every window after the first", () => {
		const bucket = new ExpiringTokenBucket<string>(2, 60);

		bucket.consume("user", 2);

		for (let window = 0; window < 3; window++) {
			vi.advanceTimersByTime(60_000);

			expect(bucket.check("user", 1)).toBe(true);
			expect(bucket.consume("user", 1)).toBe(true);
			expect(bucket.consume("user", 1)).toBe(true);
			expect(bucket.consume("user", 1)).toBe(false);
			expect(bucket.check("user", 1)).toBe(false);
		}
	});
});
