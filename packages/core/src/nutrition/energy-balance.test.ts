import { describe, expect, it } from "vitest";
import { shiftIsoDate } from "../calendar";
import {
	dailyWeights,
	type EnergyBalanceDay,
	type EnergyBalanceWeighIn,
	estimateEnergyBalance,
	MIN_PROPOSED_ENERGY,
	nextMonday,
} from "./energy-balance";

const today = "2027-01-01";

/** Every day of the window logged at `energy`, oldest first. */
function loggedDays(energy: number, count = 21): EnergyBalanceDay[] {
	return Array.from({ length: count }, (_, index) => ({
		date: shiftIsoDate(today, -(index + 1)),
		entryCount: 5,
		energy,
	}));
}

/** A weigh-in every other day, changing `perWeek` kg a week from 80 kg. */
function weighIns(
	perWeek: number,
	source?: EnergyBalanceWeighIn["source"],
): EnergyBalanceWeighIn[] {
	return Array.from({ length: 10 }, (_, index) => {
		const daysAgo = 21 - index * 2;
		return {
			date: shiftIsoDate(today, -daysAgo),
			weight: 80 + (perWeek / 7) * (21 - daysAgo),
			source,
		};
	});
}

describe("estimateEnergyBalance", () => {
	it("stable weight: expenditure equals intake", () => {
		const result = estimateEnergyBalance({
			today,
			days: loggedDays(2400),
			weighIns: weighIns(0),
			weeklyRateKg: 0,
		});
		expect(result).toMatchObject({
			status: "ready",
			completeDays: 21,
			weighInDays: 10,
			expenditure: 2400,
			weeklyChangeKg: 0,
			proposedTarget: 2400,
			floored: false,
			lowDays: [],
		});
	});

	it("losing: expenditure is above intake by the weight lost", () => {
		const result = estimateEnergyBalance({
			today,
			days: loggedDays(2000),
			weighIns: weighIns(-0.5),
			weeklyRateKg: -0.25,
		});
		if (result.status !== "ready") throw new Error(result.status);
		// 0.5 kg a week = 550 kcal a day.
		expect(result.weeklyChangeKg).toBe(-0.5);
		expect(result.expenditure).toBe(2550);
		// -0.25 kg a week = -275 kcal a day.
		expect(result.proposedTarget).toBe(2280);
		expect(result.trendWeight).toBeCloseTo(80 - (0.5 / 7) * 19, 1);
	});

	it("gaining: expenditure is below intake", () => {
		const result = estimateEnergyBalance({
			today,
			days: loggedDays(3000),
			weighIns: weighIns(0.28),
			weeklyRateKg: 0.25,
		});
		if (result.status !== "ready") throw new Error(result.status);
		expect(result.weeklyChangeKg).toBe(0.28);
		expect(result.expenditure).toBe(2690);
		expect(result.proposedTarget).toBe(2970);
	});

	it("sparse data says what is missing", () => {
		const result = estimateEnergyBalance({
			today,
			days: loggedDays(2200, 6),
			weighIns: weighIns(0).slice(0, 2),
			weeklyRateKg: 0,
		});
		expect(result).toMatchObject({
			status: "notEnoughData",
			completeDays: 6,
			weighInDays: 2,
			missing: { completeDays: 4, weighIns: 2 },
		});
	});

	it("enough days but too few weigh-ins misses only weigh-ins", () => {
		const result = estimateEnergyBalance({
			today,
			days: loggedDays(2200),
			weighIns: weighIns(0).slice(0, 3),
			weeklyRateKg: 0,
		});
		expect(result).toMatchObject({
			status: "notEnoughData",
			missing: { completeDays: 0, weighIns: 1 },
		});
	});

	it("counts only logged, past, unmarked days with known energy", () => {
		const days: EnergyBalanceDay[] = [
			...loggedDays(2000, 12),
			{ date: today, entryCount: 4, energy: 2000 },
			{ date: shiftIsoDate(today, -13), entryCount: 0, energy: 0 },
			{
				date: shiftIsoDate(today, -14),
				entryCount: 3,
				energy: 500,
				excluded: true,
			},
			{
				date: shiftIsoDate(today, -15),
				entryCount: 3,
				energy: 800,
				energyIncomplete: true,
			},
			// Outside the window.
			{ date: shiftIsoDate(today, -22), entryCount: 3, energy: 100 },
		];
		const result = estimateEnergyBalance({
			today,
			days,
			weighIns: weighIns(0),
			weeklyRateKg: 0,
		});
		expect(result).toMatchObject({
			status: "ready",
			completeDays: 12,
			expenditure: 2000,
		});
	});

	it("flags low days without leaving them out", () => {
		const days = loggedDays(2400);
		days[3] = { ...days[3], energy: 600 };
		const result = estimateEnergyBalance({
			today,
			days,
			weighIns: weighIns(0),
			weeklyRateKg: 0,
		});
		if (result.status !== "ready") throw new Error(result.status);
		expect(result.lowDays).toEqual([days[3].date]);
		expect(result.completeDays).toBe(21);
	});

	it("never proposes below the floor", () => {
		const result = estimateEnergyBalance({
			today,
			days: loggedDays(1300),
			weighIns: weighIns(0),
			weeklyRateKg: -0.5,
		});
		expect(result).toMatchObject({
			status: "ready",
			proposedTarget: MIN_PROPOSED_ENERGY,
			floored: true,
		});
	});

	it("refuses a weight jump instead of proposing an absurd goal", () => {
		// One mistyped weight (180 for 80) would otherwise propose ~233,000 kcal.
		const result = estimateEnergyBalance({
			today,
			days: loggedDays(2400),
			weighIns: [
				{ date: shiftIsoDate(today, -4), weight: 180 },
				{ date: shiftIsoDate(today, -3), weight: 80 },
				{ date: shiftIsoDate(today, -2), weight: 80 },
				{ date: shiftIsoDate(today, -1), weight: 80 },
			],
			weeklyRateKg: 0,
		});
		expect(result.status).toBe("unsteady");
	});

	it("refuses an intake no calorie goal should follow", () => {
		const result = estimateEnergyBalance({
			today,
			days: loggedDays(9000),
			weighIns: weighIns(0),
			weeklyRateKg: 0,
		});
		expect(result.status).toBe("unsteady");
	});

	it("the goal rate alone never makes the estimate unsteady", () => {
		// Near the plausibility limit, gaining pushes the proposal past it; the
		// rate control must stay, so the person can change it back.
		const result = estimateEnergyBalance({
			today,
			days: loggedDays(5800),
			weighIns: weighIns(0),
			weeklyRateKg: 0.25,
		});
		expect(result).toMatchObject({ status: "ready", proposedTarget: 6080 });
	});

	it("mixed sources: a hand-logged weight beats Apple Health on the same day", () => {
		const health = weighIns(0, "appleHealth");
		// Hand-logged on the same days, 1 kg lighter at the end: a loss.
		const manual = weighIns(-0.7, "manual").slice(5);
		const result = estimateEnergyBalance({
			today,
			days: loggedDays(2000),
			weighIns: [...health, ...manual],
			weeklyRateKg: 0,
		});
		if (result.status !== "ready") throw new Error(result.status);
		expect(result.weighInDays).toBe(10);
		expect(result.weeklyChangeKg).toBeLessThan(0);
	});

	it("mixed sources on different days all count", () => {
		const all = weighIns(0).map((row, index) => ({
			...row,
			source: index % 2 ? ("appleHealth" as const) : undefined,
		}));
		const result = estimateEnergyBalance({
			today,
			days: loggedDays(2000),
			weighIns: all,
			weeklyRateKg: 0,
		});
		expect(result).toMatchObject({ status: "ready", weighInDays: 10 });
	});
});

describe("dailyWeights", () => {
	it("keeps Apple Health when it is the only weight of the day", () => {
		expect(
			dailyWeights([
				{ date: "2027-01-02", weight: 80, source: "appleHealth" },
				{ date: "2027-01-01", weight: 81, source: "appleHealth" },
				{ date: "2027-01-01", weight: 82 },
			]),
		).toEqual([
			{ date: "2027-01-01", weight: 82 },
			{ date: "2027-01-02", weight: 80 },
		]);
	});

	it("ignores impossible weights", () => {
		expect(dailyWeights([{ date: "2027-01-01", weight: 0 }])).toEqual([]);
	});
});

describe("nextMonday", () => {
	it("is the Monday after any day, a Monday included", () => {
		expect(nextMonday("2027-01-01")).toBe("2027-01-04");
		expect(nextMonday("2027-01-04")).toBe("2027-01-11");
		expect(nextMonday("2027-01-10")).toBe("2027-01-11");
	});
});
