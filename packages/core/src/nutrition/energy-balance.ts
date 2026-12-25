import {
	type IsoDate,
	isoDayOffset,
	isoWeekday,
	shiftIsoDate,
} from "../calendar";

/**
 * Energy balance (ADR 0020): expenditure from intake and body weight, never
 * from Activities. Pure, so the server, the phone and tests agree.
 */

/** Days before today the estimate reads. Today never counts. */
export const ENERGY_BALANCE_WINDOW_DAYS = 21;
export const ENERGY_BALANCE_MIN_COMPLETE_DAYS = 10;
export const ENERGY_BALANCE_MIN_WEIGH_INS = 4;
/** Energy in one kilogram of body weight change. */
export const KCAL_PER_KG = 7700;
/** The proposal never goes below this, whatever the rate. */
export const MIN_PROPOSED_ENERGY = 1200;
/**
 * A weight trend faster than this, in kg a week, is a bad weigh-in or a unit
 * mix-up, not real change: the estimate refuses it instead of proposing.
 */
export const MAX_STEADY_WEEKLY_CHANGE_KG = 1.5;
/**
 * Above this the expenditure itself is implausible. It does not depend on the
 * goal rate, so changing the rate never hides the rate control.
 */
export const MAX_PLAUSIBLE_EXPENDITURE = 6000;
/** A complete day under this share of the average intake is flagged. */
const LOW_DAY_SHARE = 0.5;

/** Weekly weight change a person can aim for, in kg (negative loses). */
export const GOAL_RATES = [-0.5, -0.25, 0, 0.25] as const;
export type GoalRate = (typeof GOAL_RATES)[number];

export function isGoalRate(value: number): value is GoalRate {
	return (GOAL_RATES as readonly number[]).includes(value);
}

export type EnergyBalanceDay = {
	readonly date: IsoDate;
	readonly entryCount: number;
	/** kcal logged that day. */
	readonly energy: number;
	/** Some entry has no energy value: the day's total is a lower bound. */
	readonly energyIncomplete?: boolean;
	/** The person unmarked the day: it is not complete. */
	readonly excluded?: boolean;
};

export type EnergyBalanceWeighIn = {
	readonly date: IsoDate;
	/** kg. */
	readonly weight: number;
	/** Absent or "manual" is logged by hand. */
	readonly source?: "manual" | "appleHealth";
};

export type EnergyBalanceInput = {
	readonly today: IsoDate;
	readonly days: readonly EnergyBalanceDay[];
	readonly weighIns: readonly EnergyBalanceWeighIn[];
	readonly weeklyRateKg: number;
};

type Counts = {
	readonly from: IsoDate;
	readonly to: IsoDate;
	readonly completeDays: number;
	readonly weighInDays: number;
};

export type EnergyBalance =
	| (Counts & {
			readonly status: "notEnoughData";
			/** How many more of each the estimate needs; 0 when there are enough. */
			readonly missing: {
				readonly completeDays: number;
				readonly weighIns: number;
			};
	  })
	| (Counts & {
			/** The weights or intake move too far to trust; check recent entries. */
			readonly status: "unsteady";
			readonly weeklyChangeKg: number;
	  })
	| (Counts & {
			readonly status: "ready";
			/** Average kcal on complete days. */
			readonly averageIntake: number;
			/** Estimated kcal burned a day, rounded to 10. */
			readonly expenditure: number;
			/** kg on the window's last day, from the fitted line. */
			readonly trendWeight: number;
			/** kg a week from the fitted line; negative is losing. */
			readonly weeklyChangeKg: number;
			/** Calorie goal for the rate, rounded to 10. */
			readonly proposedTarget: number;
			/** The proposal hit `MIN_PROPOSED_ENERGY`. */
			readonly floored: boolean;
			/** Complete days far below the average: likely partly logged. */
			readonly lowDays: readonly IsoDate[];
	  });

/** Whether a day counts as complete: logged, past, and not unmarked. */
export function isCompleteDay(day: EnergyBalanceDay, today: IsoDate): boolean {
	return (
		day.date < today &&
		day.entryCount > 0 &&
		day.excluded !== true &&
		day.energyIncomplete !== true
	);
}

/** One weight per day: a hand-logged weight beats an Apple Health one. */
export function dailyWeights(
	weighIns: readonly EnergyBalanceWeighIn[],
): { date: IsoDate; weight: number }[] {
	const byDate = new Map<IsoDate, EnergyBalanceWeighIn[]>();
	for (const weighIn of weighIns) {
		if (!Number.isFinite(weighIn.weight) || weighIn.weight <= 0) continue;
		byDate.set(weighIn.date, [...(byDate.get(weighIn.date) ?? []), weighIn]);
	}
	return [...byDate.entries()]
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.map(([date, rows]) => {
			const manual = rows.filter((row) => row.source !== "appleHealth");
			const counted = manual.length > 0 ? manual : rows;
			return {
				date,
				weight:
					counted.reduce((sum, row) => sum + row.weight, 0) / counted.length,
			};
		});
}

function roundTo10(value: number) {
	return Math.round(value / 10) * 10;
}

/** The days the estimate reads: the window before `today`. */
export function energyBalanceWindow(today: IsoDate): {
	from: IsoDate;
	to: IsoDate;
} {
	return {
		from: shiftIsoDate(today, -ENERGY_BALANCE_WINDOW_DAYS),
		to: shiftIsoDate(today, -1),
	};
}

export function estimateEnergyBalance({
	today,
	days,
	weighIns,
	weeklyRateKg,
}: EnergyBalanceInput): EnergyBalance {
	const { from, to } = energyBalanceWindow(today);
	const inWindow = (date: IsoDate) => date >= from && date <= to;
	const complete = days.filter(
		(day) => inWindow(day.date) && isCompleteDay(day, today),
	);
	const weights = dailyWeights(weighIns.filter((w) => inWindow(w.date)));
	const counts = {
		from,
		to,
		completeDays: complete.length,
		weighInDays: weights.length,
	};
	if (
		complete.length < ENERGY_BALANCE_MIN_COMPLETE_DAYS ||
		weights.length < ENERGY_BALANCE_MIN_WEIGH_INS
	)
		return {
			...counts,
			status: "notEnoughData",
			missing: {
				completeDays: Math.max(
					0,
					ENERGY_BALANCE_MIN_COMPLETE_DAYS - complete.length,
				),
				weighIns: Math.max(0, ENERGY_BALANCE_MIN_WEIGH_INS - weights.length),
			},
		};

	const averageIntake =
		complete.reduce((sum, day) => sum + day.energy, 0) / complete.length;
	// Least squares through (day index, weight).
	const xs = weights.map((w) => isoDayOffset(from, w.date));
	const ys = weights.map((w) => w.weight);
	const meanX = xs.reduce((a, b) => a + b, 0) / xs.length;
	const meanY = ys.reduce((a, b) => a + b, 0) / ys.length;
	let sxy = 0;
	let sxx = 0;
	for (let i = 0; i < xs.length; i++) {
		sxy += (xs[i] - meanX) * (ys[i] - meanY);
		sxx += (xs[i] - meanX) ** 2;
	}
	// Weigh-ins on distinct days always spread x, but guard anyway.
	const slopePerDay = sxx === 0 ? 0 : sxy / sxx;
	const trendWeight = meanY + slopePerDay * (isoDayOffset(from, to) - meanX);
	const expenditure = averageIntake - slopePerDay * KCAL_PER_KG;
	const raw = expenditure + (weeklyRateKg * KCAL_PER_KG) / 7;
	const weeklyChangeKg = Math.round(slopePerDay * 7 * 100) / 100;
	if (
		Math.abs(slopePerDay * 7) > MAX_STEADY_WEEKLY_CHANGE_KG ||
		expenditure > MAX_PLAUSIBLE_EXPENDITURE
	)
		return { ...counts, status: "unsteady", weeklyChangeKg };
	const floored = raw < MIN_PROPOSED_ENERGY;
	return {
		...counts,
		status: "ready",
		averageIntake,
		expenditure: roundTo10(expenditure),
		trendWeight: Math.round(trendWeight * 10) / 10,
		weeklyChangeKg,
		proposedTarget: floored ? MIN_PROPOSED_ENERGY : roundTo10(raw),
		floored,
		lowDays: complete
			.filter((day) => day.energy < averageIntake * LOW_DAY_SHARE)
			.map((day) => day.date),
	};
}

/** The Monday after `today`: where an accepted proposal starts. */
export function nextMonday(today: IsoDate): IsoDate {
	return shiftIsoDate(today, 7 - isoWeekday(today));
}
