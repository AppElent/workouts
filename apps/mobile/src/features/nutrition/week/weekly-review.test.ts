import {
	canGoToNextWeek,
	emptyReviewTotals,
	previousWeekSummary,
	weekDates,
} from "./weekly-review";

describe("Week overview helpers", () => {
	it("builds a stable Monday-to-Sunday week and stops after the current week", () => {
		expect(weekDates("2026-09-07")).toEqual([
			"2026-09-07",
			"2026-09-08",
			"2026-09-09",
			"2026-09-10",
			"2026-09-11",
			"2026-09-12",
			"2026-09-13",
		]);
		expect(canGoToNextWeek("2026-08-31", "2026-09-09")).toBe(true);
		expect(canGoToNextWeek("2026-09-07", "2026-09-09")).toBe(false);
	});
});

describe("previousWeekSummary", () => {
	const day = (date: string, energy: number | null) => {
		const totals = emptyReviewTotals();
		if (energy !== null)
			totals.energy = { ...totals.energy, amount: energy, entryCount: 2 };
		return {
			date,
			entryCount: energy === null ? 0 : 2,
			totals,
			goals: [],
		};
	};

	it("counts logged days and averages over them only", () => {
		const days = weekDates("2026-11-30").map((date, index) =>
			day(date, index < 3 ? [2000, 2400, 2200][index] : null),
		);
		const summary = previousWeekSummary(days, "2026-12-08");
		expect(summary.loggedDays).toBe(3);
		expect(summary.averages.find((a) => a.nutrient === "energy")?.value).toBe(
			2200,
		);
	});

	it("has no averages for a week without logged days", () => {
		const days = weekDates("2026-11-30").map((date) => day(date, null));
		expect(previousWeekSummary(days, "2026-12-08")).toEqual({
			loggedDays: 0,
			averages: [],
		});
	});
});
