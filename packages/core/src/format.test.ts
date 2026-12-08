import { describe, expect, it } from "vitest";
import { changeFrom, formatClock, formatDuration, formatPace } from "./format";

describe("formatClock", () => {
	it("adds hours only from an hour and drops partial seconds", () => {
		expect(formatClock(0)).toBe("0:00");
		expect(formatClock(59.9)).toBe("0:59");
		expect(formatClock(3599)).toBe("59:59");
		expect(formatClock(3600)).toBe("1:00:00");
		expect(formatClock(3767)).toBe("1:02:47");
		expect(formatClock(-5)).toBe("0:00");
		expect(formatClock(Number.NaN)).toBe("0:00");
	});
});

describe("formatDuration", () => {
	const en = { hour: "h", minute: "min", second: "s" };
	const nl = { hour: "u", minute: "min", second: "s" };

	it("always writes a unit, rounded to the minute by default", () => {
		expect(formatDuration(0, en)).toBe("0 min");
		expect(formatDuration(45, en)).toBe("45 s");
		expect(formatDuration(24 * 60 + 21, en)).toBe("24 min");
		expect(formatDuration(48 * 60 + 40, en)).toBe("49 min");
		expect(formatDuration(59 * 60 + 40, en)).toBe("1 h");
		expect(formatDuration(2 * 3600 + 28 * 60, en)).toBe("2 h 28 min");
		expect(formatDuration(2 * 3600 + 28 * 60, nl)).toBe("2 u 28 min");
	});

	it("keeps every part at second precision", () => {
		expect(formatDuration(24 * 60 + 21, en, "second")).toBe("24 min 21 s");
		expect(formatDuration(3600 + 24 * 60 + 21, nl, "second")).toBe(
			"1 u 24 min 21 s",
		);
		expect(formatDuration(3600, en, "second")).toBe("1 h");
		expect(formatDuration(0, en, "second")).toBe("0 s");
	});

	it("treats invalid input as zero", () => {
		expect(formatDuration(-5, en)).toBe("0 min");
		expect(formatDuration(Number.NaN, en)).toBe("0 min");
	});
});

describe("changeFrom (the delta rule)", () => {
	it("gives the absolute change on a small base, never a percentage", () => {
		// 600 → 8274 kg would read "▲ 1279%" as a percentage.
		expect(changeFrom(8274, 600)).toEqual({ direction: "up", amount: 7674 });
		expect(changeFrom(12, 1)).toEqual({ direction: "up", amount: 11 });
	});

	it("compares with a zero base as an absolute change", () => {
		expect(changeFrom(320, 0)).toEqual({ direction: "up", amount: 320 });
		expect(changeFrom(0, 0)).toEqual({ direction: "same", amount: 0 });
	});

	it("gives the absolute change on a normal base", () => {
		expect(changeFrom(4280, 3960)).toEqual({ direction: "up", amount: 320 });
		expect(changeFrom(8240, 12100)).toEqual({
			direction: "down",
			amount: 3860,
		});
		expect(changeFrom(4280, 4280)).toEqual({ direction: "same", amount: 0 });
	});

	it("has nothing to say without a base", () => {
		expect(changeFrom(4280, null)).toBeNull();
		expect(changeFrom(4280, undefined)).toBeNull();
		expect(changeFrom(Number.NaN, 10)).toBeNull();
	});
});

describe("formatPace", () => {
	it("rounds to whole seconds per kilometre", () => {
		expect(formatPace(245.4)).toBe("4:05 /km");
		expect(formatPace(299.6)).toBe("5:00 /km");
		expect(formatPace(null)).toBeNull();
		expect(formatPace(Number.POSITIVE_INFINITY)).toBeNull();
	});
});
