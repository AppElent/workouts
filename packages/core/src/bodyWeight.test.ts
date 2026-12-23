import { describe, expect, it } from "vitest";
import {
	countsAsWeight,
	markUncountedWeights,
	weightTrendSpan,
} from "./bodyWeight";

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

describe("weightTrendSpan", () => {
	const start = day("2026-12-01T07:00:00Z");
	const span = (end: string, offset = 0) =>
		weightTrendSpan(start, day(end), () => offset);

	it("counts local calendar days under two weeks", () => {
		expect(span("2026-12-04T06:00:00Z")).toEqual({ unit: "days", count: 3 });
		expect(span("2026-12-01T10:00:00Z")).toEqual({ unit: "days", count: 0 });
		// 23:30 local on Dec 1 in UTC+1 is still the same day as 08:00.
		expect(span("2026-12-01T22:30:00Z", 60)).toEqual({
			unit: "days",
			count: 0,
		});
	});

	it("counts whole weeks rounded down after that", () => {
		expect(span("2026-12-15T07:00:00Z")).toEqual({ unit: "weeks", count: 2 });
		expect(span("2027-01-09T07:00:00Z")).toEqual({ unit: "weeks", count: 5 });
		expect(span("2027-01-11T07:00:00Z")).toEqual({ unit: "weeks", count: 5 });
		expect(span("2027-01-12T07:00:00Z")).toEqual({ unit: "weeks", count: 6 });
	});

	it("uses each date's own offset across a DST change", () => {
		// Amsterdam: Oct 24 00:30 CEST to Dec 4 00:30 CET 2026 is 41 days.
		const amsterdam = (instant: number) =>
			instant < day("2026-10-25T01:00:00Z") ? 120 : 60;
		expect(
			weightTrendSpan(
				day("2026-10-23T22:30:00Z"),
				day("2026-12-03T23:30:00Z"),
				amsterdam,
			),
		).toEqual({ unit: "weeks", count: 5 });
	});
});
