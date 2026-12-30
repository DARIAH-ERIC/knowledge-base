import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExpiringTokenBucket, RefillingTokenBucket } from "./index";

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

describe("RefillingTokenBucket", () => {
	/** The number of attempts allowed when there is one every `intervalMs`. */
	function countAllowed(
		bucket: RefillingTokenBucket<string>,
		cost: number,
		intervalMs: number,
		attempts: number,
	): number {
		let allowed = 0;

		for (let attempt = 0; attempt < attempts; attempt++) {
			vi.advanceTimersByTime(intervalMs);

			if (bucket.consume("user", cost)) {
				allowed++;
			}
		}

		return allowed;
	}

	it("allows `max` attempts at once", () => {
		const bucket = new RefillingTokenBucket<string>(3, 10);

		expect(countAllowed(bucket, 1, 0, 5)).toBe(3);
		expect(bucket.check("user", 1)).toBe(false);
	});

	it("refills while there are attempts more often than the refill interval", () => {
		const bucket = new RefillingTokenBucket<string>(3, 10);
		bucket.consume("user", 3);

		// Every 4 seconds for 120 seconds, with one token every 10 seconds.
		expect(countAllowed(bucket, 1, 4000, 30)).toBe(12);
	});

	it("refills for attempts which cost more than one token", () => {
		const bucket = new RefillingTokenBucket<string>(100, 1);
		bucket.consume("user", 100);

		// Every half second for 60 seconds, with 3 tokens every 3 seconds.
		expect(countAllowed(bucket, 3, 500, 120)).toBe(20);
	});

	it("agrees with `check`", () => {
		const bucket = new RefillingTokenBucket<string>(3, 10);
		bucket.consume("user", 3);

		for (let attempt = 0; attempt < 30; attempt++) {
			vi.advanceTimersByTime(4000);

			const isAllowed = bucket.check("user", 1);
			expect(bucket.consume("user", 1)).toBe(isAllowed);
		}
	});

	it("does not save up more than `max`, or time while it is full", () => {
		const bucket = new RefillingTokenBucket<string>(3, 10);
		bucket.consume("user", 3);

		vi.advanceTimersByTime(99_000);
		expect(countAllowed(bucket, 1, 0, 5)).toBe(3);

		vi.advanceTimersByTime(9000);
		expect(bucket.consume("user", 1)).toBe(false);
		vi.advanceTimersByTime(1000);
		expect(bucket.consume("user", 1)).toBe(true);
	});
});
