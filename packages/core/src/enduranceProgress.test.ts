import { describe, expect, it } from "vitest";
import {
	BEST_EFFORT_PACE_BANDS,
	bestEffortRank,
	bestEfforts,
	isValidWeeklyGoalMeters,
	parseWeeklyGoalKilometers,
	rollingEnduranceRates,
	weeklyGoalProgress,
} from "./enduranceProgress";

describe("weekly goal", () => {
	it("accepts whole kilometres from 1 to 1000", () => {
		expect(isValidWeeklyGoalMeters(1000)).toBe(true);
		expect(isValidWeeklyGoalMeters(1_000_000)).toBe(true);
		expect(isValidWeeklyGoalMeters(0)).toBe(false);
		expect(isValidWeeklyGoalMeters(1_001_000)).toBe(false);
		expect(isValidWeeklyGoalMeters(1500)).toBe(false);
		expect(isValidWeeklyGoalMeters(-1000)).toBe(false);
		expect(isValidWeeklyGoalMeters(Number.NaN)).toBe(false);
	});

	it("parses input and rounds decimals down", () => {
		expect(parseWeeklyGoalKilometers("25")).toBe(25);
		expect(parseWeeklyGoalKilometers(" 25,9 ")).toBe(25);
		expect(parseWeeklyGoalKilometers("1000.4")).toBe(1000);
		expect(parseWeeklyGoalKilometers("")).toBeNull();
		expect(parseWeeklyGoalKilometers("0")).toBeNull();
		expect(parseWeeklyGoalKilometers("0.9")).toBeNull();
		expect(parseWeeklyGoalKilometers("1001")).toBeNull();
		expect(parseWeeklyGoalKilometers("-3")).toBeNull();
		expect(parseWeeklyGoalKilometers("1e3")).toBeNull();
	});

	it("reports progress, remainder and reached", () => {
		expect(weeklyGoalProgress(14_600, 25_000)).toEqual({
			fraction: 0.584,
			remainingMeters: 10_400,
			reached: false,
		});
		expect(weeklyGoalProgress(30_000, 25_000)).toEqual({
			fraction: 1,
			remainingMeters: 0,
			reached: true,
		});
	});
});

const week = (distanceMeters: number, durationSeconds: number) => ({
	distanceMeters,
	durationSeconds,
});
const empty = week(0, 0);

describe("rolling pace and speed", () => {
	it("divides total duration by total distance over four weeks", () => {
		const weeks = [week(5000, 1500), empty, empty, week(5000, 1300), empty];
		const { points, line } = rollingEnduranceRates(weeks, "running");
		// Window 1: weeks 0–3 → 2800 s over 10 km; window 2: weeks 1–4 → 1300 s over 5 km.
		expect(points).toEqual([280, 260]);
		expect(line).toBe(true);
	});

	it("leaves a gap for an empty window", () => {
		const weeks = [
			week(10_000, 3000),
			empty,
			empty,
			empty,
			empty,
			empty,
			empty,
			week(10_000, 2900),
		];
		expect(rollingEnduranceRates(weeks, "running").points).toEqual([
			300,
			null,
			null,
			null,
			290,
		]);
	});

	it("uses km/h for rides", () => {
		const weeks = [empty, empty, week(20_000, 3600), week(40_000, 3600)];
		expect(rollingEnduranceRates(weeks, "cycling").points).toEqual([30]);
	});

	it("draws no line with fewer than two weeks of activities", () => {
		const weeks = [week(5000, 1500), empty, empty, empty, empty];
		const result = rollingEnduranceRates(weeks, "running");
		expect(result.points).toEqual([300, null]);
		expect(result.line).toBe(false);
		expect(rollingEnduranceRates([], "running")).toEqual({
			points: [],
			line: false,
		});
	});
});

const run = (
	id: string,
	distanceMeters: number,
	durationSeconds: number,
	occurredAt = 0,
) => ({ id, sport: "running", distanceMeters, durationSeconds, occurredAt });
const ride = (id: string, distanceMeters: number, occurredAt = 0) => ({
	id,
	sport: "cycling",
	distanceMeters,
	durationSeconds: 3600,
	occurredAt,
});

describe("best efforts", () => {
	it("picks the best average pace of whole runs per distance", () => {
		const found = bestEfforts([
			run("a", 6400, 6400 * 0.302), // 5:02 /km
			run("b", 10_100, 10_100 * 0.314), // 5:14 /km
			run("c", 4000, 4000 * 0.25), // fast but under 5 km
			run("d", 12_000, 12_000 * 0.33),
		]);
		expect(found.map(({ kind, id }) => [kind, id])).toEqual([
			["fastest5k", "a"],
			["fastest10k", "b"],
		]);
	});

	it("needs at least two qualifying activities", () => {
		expect(bestEfforts([run("a", 5000, 1500), run("b", 4999, 1000)])).toEqual(
			[],
		);
		expect(bestEfforts([ride("r", 64_200)])).toEqual([]);
	});

	it("gives a tie to the earliest activity", () => {
		const found = bestEfforts([
			run("late", 5000, 1500, 200),
			run("early", 10_000, 3000, 100),
		]);
		expect(found.find((item) => item.kind === "fastest5k")?.id).toBe("early");
		expect(
			bestEfforts([ride("late", 50_000, 9), ride("early", 50_000, 1)])[0],
		).toMatchObject({ kind: "longestRide", id: "early" });
	});

	it("picks the longest ride and ignores the other sport", () => {
		const found = bestEfforts([
			ride("short", 20_000),
			ride("long", 64_200),
			run("a", 70_000, 30_000),
		]);
		expect(found).toEqual([
			{
				kind: "longestRide",
				id: "long",
				sport: "cycling",
				occurredAt: 0,
				distanceMeters: 64_200,
				durationSeconds: 3600,
			},
		]);
	});

	it("follows an edit or delete because it is computed from the list", () => {
		const runs = [run("a", 5000, 1400), run("b", 5000, 1500)];
		expect(bestEfforts(runs)[0].id).toBe("a");
		expect(
			bestEfforts([{ ...runs[0], durationSeconds: 1600 }, runs[1]])[0].id,
		).toBe("b");
		expect(bestEfforts([runs[1]])).toEqual([]);
	});
});

describe("bestEffortRank", () => {
	it("bands runs by the longest best effort they reach", () => {
		expect(BEST_EFFORT_PACE_BANDS).toEqual([10_000, 5000]);
		const rank = (distanceMeters: number, durationSeconds = 1800) =>
			bestEffortRank({
				sport: "running",
				occurredAt: 7,
				distanceMeters,
				durationSeconds,
			});
		expect(rank(4999)).toEqual({
			sport: "running",
			occurredAt: 7,
			paceBandMeters: 0,
			secondsPerKm: (1800 * 1000) / 4999,
		});
		expect(rank(5000).paceBandMeters).toBe(5000);
		expect(rank(9999).paceBandMeters).toBe(5000);
		expect(rank(10_000)).toMatchObject({
			paceBandMeters: 10_000,
			secondsPerKm: 180,
		});
		expect(rank(5000, 0).secondsPerKm).toBeUndefined();
	});

	it("leaves rides unbanded", () => {
		expect(
			bestEffortRank({
				sport: "cycling",
				occurredAt: 7,
				distanceMeters: 64_200,
				durationSeconds: 8466,
			}),
		).toEqual({ sport: "cycling", occurredAt: 7 });
	});
});
