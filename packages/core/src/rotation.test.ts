import { describe, expect, it } from "vitest";
import {
	appendEntry,
	MAX_ROTATION_LENGTH,
	moveEntry,
	removeEntry,
	sameAsBase,
} from "./rotation";

const ids = ["push", "pull", "legs"];

describe("moveEntry", () => {
	it("keeps the next entry when another moves past it", () => {
		expect(moveEntry(ids, 1, 0, 2)).toEqual({
			ids: ["pull", "legs", "push"],
			next: 0,
		});
	});
	it("follows the next entry when it moves", () => {
		expect(moveEntry(ids, 1, 1, 0)).toEqual({
			ids: ["pull", "push", "legs"],
			next: 0,
		});
	});
});

describe("removeEntry", () => {
	it("keeps the next entry when an earlier one goes", () => {
		expect(removeEntry(ids, 2, 0)).toEqual({ ids: ["pull", "legs"], next: 1 });
	});
	it("makes the following entry next, wrapping", () => {
		expect(removeEntry(ids, 1, 1)).toEqual({ ids: ["push", "legs"], next: 1 });
		expect(removeEntry(ids, 2, 2)).toEqual({ ids: ["push", "pull"], next: 0 });
	});
});

describe("appendEntry", () => {
	it("appends a repeat and keeps the next entry", () => {
		expect(appendEntry(ids, 1, "push")).toEqual({
			ids: ["push", "pull", "legs", "push"],
			next: 1,
		});
	});
	it("stops at the limit", () => {
		const full = Array.from({ length: MAX_ROTATION_LENGTH }, () => "push");
		expect(appendEntry(full, 0, "legs").ids).toHaveLength(MAX_ROTATION_LENGTH);
	});
});

describe("sameAsBase", () => {
	it("compares order and next", () => {
		const base = { routineIds: ids, nextIndex: 1 };
		expect(sameAsBase({ ids: [...ids], next: 1, base })).toBe(true);
		expect(sameAsBase({ ids, next: 2, base })).toBe(false);
		expect(sameAsBase({ ids: [], next: 0, base: null })).toBe(true);
		expect(sameAsBase({ ids: [...ids].reverse(), next: 1, base })).toBe(false);
		expect(sameAsBase({ ids: ["push"], next: 0, base: null })).toBe(false);
	});
});
