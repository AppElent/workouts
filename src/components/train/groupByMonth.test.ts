import { describe, expect, it } from "vitest";
import { groupByMonth } from "./sessionFormat";

const row = (id: string, date: Date) => ({
	_id: id,
	date: date.getTime(),
	durationSeconds: 3600,
	setCount: 10,
	volumeKg: 1000,
});

describe("groupByMonth", () => {
	it("keeps the order and starts a group per calendar month", () => {
		const groups = groupByMonth([
			row("a", new Date(2026, 11, 7)),
			row("b", new Date(2026, 11, 1)),
			row("c", new Date(2026, 10, 30)),
		]);
		expect(groups.map((g) => g.sessions.map((s) => s._id))).toEqual([
			["a", "b"],
			["c"],
		]);
	});
});
