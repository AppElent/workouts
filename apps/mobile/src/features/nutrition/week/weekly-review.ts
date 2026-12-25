import {
	type IsoDate,
	NUTRIENT_KEYS,
	type NutrientKey,
	type NutrientTotal,
	shiftIsoDate,
	weekAverage,
	weekStartMonday,
} from "@foundry/core";
import { todayIsoDate } from "../../../dates/calendar-day";
import { MACRO_NUTRIENTS } from "../use-nutrient-fields";

export type WeeklyReviewDay = {
	readonly date: IsoDate;
	readonly entryCount: number;
	readonly totals: Record<NutrientKey, NutrientTotal>;
	readonly goals: readonly WeeklyGoal[];
	readonly goalBasis?: "effective" | "reference";
	readonly effectiveFrom?: string | null;
	/** Unmarked: not counted toward the expenditure estimate (ADR 0021). */
	readonly excluded?: boolean;
};

export type WeeklyGoal = {
	readonly nutrient: NutrientKey;
	readonly direction: "min" | "max";
	readonly target: number;
};

export function weekDates(startDate: IsoDate): readonly IsoDate[] {
	return Array.from({ length: 7 }, (_, index) =>
		shiftIsoDate(startDate, index),
	);
}

export function weekEndDate(startDate: IsoDate): IsoDate {
	return shiftIsoDate(startDate, 6);
}

export function canGoToNextWeek(
	weekStart: IsoDate,
	today: IsoDate = todayIsoDate(),
): boolean {
	return weekStart < weekStartMonday(today);
}

export function emptyReviewTotals(): Record<NutrientKey, NutrientTotal> {
	return Object.fromEntries(
		NUTRIENT_KEYS.map((key) => [
			key,
			{
				amount: 0,
				entryCount: 0,
				valueCount: 0,
				traceCount: 0,
				absentCount: 0,
				incomplete: false,
				qualified: false,
			},
		]),
	) as Record<NutrientKey, NutrientTotal>;
}

/** The nutrients an empty week shows the previous week's averages for. */
export const PREVIOUS_WEEK_NUTRIENTS = ["energy", ...MACRO_NUTRIENTS] as const;

export type PreviousWeekSummary = {
	readonly loggedDays: number;
	readonly averages: readonly {
		readonly nutrient: (typeof PREVIOUS_WEEK_NUTRIENTS)[number];
		readonly value: number;
		/** Includes estimates: shown with "~". */
		readonly qualified: boolean;
	}[];
};

/**
 * What an empty week shows of the week before it: how many days were logged
 * and the average per logged day, over the same days the week review counts.
 */
export function previousWeekSummary(
	days: readonly WeeklyReviewDay[],
	today: IsoDate,
): PreviousWeekSummary {
	return {
		loggedDays: days.filter((day) => day.date <= today && day.entryCount > 0)
			.length,
		averages: PREVIOUS_WEEK_NUTRIENTS.flatMap((nutrient) => {
			const average = weekAverage(days, nutrient, today);
			return average
				? [{ nutrient, value: average.value, qualified: average.qualified }]
				: [];
		}),
	};
}
