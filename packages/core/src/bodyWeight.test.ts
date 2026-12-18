import { describe, expect, it } from "vitest";
import { countsAsWeight, markUncountedWeights } from "./bodyWeight";

const day = (iso: string) => Date.parse(iso);

describe("markUncountedWeights", () => {
	it("lets a manual weight win over a Health weight on the same local day", () => {
		const rows = markUncountedWeights(
			[
				{ date: day("2026-12-15T20:00:00Z"), weight: 81.3 },
				{
					date: day("2026-12-15T06:00:00Z"),
					weight: 81.6,
					source: "appleHealth" as const,
				},
				{
					date: day("2026-12-14T06:00:00Z"),
					weight: 81.4,
					source: "appleHealth" as const,
				},
			],
			0,
		);
		expect(rows.map((row) => row.weightNotCounted)).toEqual([
			undefined,
			true,
			undefined,
		]);
		expect(rows.filter(countsAsWeight).map((row) => row.weight)).toEqual([
			81.3, 81.4,
		]);
	});

	it("keeps a Health weight when the manual row has no weight", () => {
		const rows = markUncountedWeights(
			[
				{ date: day("2026-12-15T20:00:00Z"), weight: undefined },
				{
					date: day("2026-12-15T06:00:00Z"),
					weight: 81.6,
					source: "appleHealth" as const,
				},
			],
			0,
		);
		expect(rows[1]?.weightNotCounted).toBeUndefined();
	});

	it("compares local days at the given offset", () => {
		const rows = [
			{ date: day("2026-12-15T23:30:00Z"), weight: 81 },
			{
				date: day("2026-12-16T06:00:00Z"),
				weight: 82,
				source: "appleHealth" as const,
			},
		];
		expect(markUncountedWeights(rows, 0)[1]?.weightNotCounted).toBeUndefined();
		// 23:30 UTC is 00:30 on the 16th in CET.
		expect(markUncountedWeights(rows, 60)[1]?.weightNotCounted).toBe(true);
	});
});
