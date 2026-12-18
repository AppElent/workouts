import type { EnduranceSport } from "./activity";
import { enduranceTotals } from "./activity";

/** A weekly distance goal is whole kilometres in this range (APP-1816). */
export const WEEKLY_GOAL_LIMITS = {
	minKilometers: 1,
	maxKilometers: 1000,
} as const;

/** Whole kilometres in range, as stored in `enduranceGoals.weeklyDistanceMeters`. */
export function isValidWeeklyGoalMeters(meters: number): boolean {
	if (!Number.isSafeInteger(meters) || meters % 1000 !== 0) return false;
	const kilometers = meters / 1000;
	return (
		kilometers >= WEEKLY_GOAL_LIMITS.minKilometers &&
		kilometers <= WEEKLY_GOAL_LIMITS.maxKilometers
	);
}

/**
 * Reads typed goal input: digits only, decimals rounded down on entry.
 * Returns whole kilometres, or null when empty or out of range.
 */
export function parseWeeklyGoalKilometers(text: string): number | null {
	const trimmed = text.trim().replace(",", ".");
	if (!/^\d+(\.\d*)?$/.test(trimmed)) return null;
	const kilometers = Math.floor(Number(trimmed));
	return isValidWeeklyGoalMeters(kilometers * 1000) ? kilometers : null;
}

export function weeklyGoalProgress(distanceMeters: number, goalMeters: number) {
	const remainingMeters = Math.max(0, goalMeters - distanceMeters);
	return {
		fraction: goalMeters > 0 ? Math.min(1, distanceMeters / goalMeters) : 0,
		remainingMeters,
		reached: remainingMeters === 0,
	};
}

type WeekTotals = { distanceMeters: number; durationSeconds: number };

/** Weeks in the rolling pace or speed window: the week and the three before it. */
export const ROLLING_WEEKS = 4;

/**
 * The 4-week rolling rate for each of `weeks.length - 3` weeks, oldest first.
 * `weeks` runs oldest to newest and includes the three weeks before the first
 * point. Each point is total duration over total distance for its window, so a
 * long run weighs more than a short one; an empty window is `null`, a gap.
 * `line` is false when fewer than two weeks have activities: then no line.
 */
export function rollingEnduranceRates(
	weeks: readonly WeekTotals[],
	sport: EnduranceSport,
) {
	const points: (number | null)[] = [];
	for (let end = ROLLING_WEEKS - 1; end < weeks.length; end++) {
		const totals = enduranceTotals(
			weeks.slice(end - ROLLING_WEEKS + 1, end + 1),
		);
		points.push(
			sport === "running"
				? totals.paceSecondsPerKilometer
				: totals.speedKilometersPerHour,
		);
	}
	const activeWeeks = weeks.filter((week) => week.distanceMeters > 0).length;
	const line =
		activeWeeks >= 2 && points.filter((point) => point !== null).length >= 2;
	return { points, line };
}

export const BEST_EFFORT_KINDS = [
	"fastest5k",
	"fastest10k",
	"longestRide",
] as const;
export type BestEffortKind = (typeof BEST_EFFORT_KINDS)[number];

const RULES: Record<
	BestEffortKind,
	{ sport: EnduranceSport; minMeters: number }
> = {
	fastest5k: { sport: "running", minMeters: 5000 },
	fastest10k: { sport: "running", minMeters: 10000 },
	longestRide: { sport: "cycling", minMeters: 0 },
};

// Run minimums are stored per Activity as `paceBandMeters` (APP-1860): a new
// running kind needs a backfill of that field.

/** A badge needs at least this many qualifying activities. */
export const BEST_EFFORT_MIN_QUALIFYING = 2;

export type BestEffortCandidate = {
	id: string;
	sport: string;
	occurredAt: number;
	distanceMeters: number;
	durationSeconds: number;
};

export type BestEffort = BestEffortCandidate & { kind: BestEffortKind };

/** Negative when `a` beats `b`. Ties go to the earliest activity. */
function compare(
	kind: BestEffortKind,
	a: BestEffortCandidate,
	b: BestEffortCandidate,
) {
	const better =
		kind === "longestRide"
			? b.distanceMeters - a.distanceMeters
			: // Average pace of the whole activity, compared without division.
				a.durationSeconds * b.distanceMeters -
				b.durationSeconds * a.distanceMeters;
	return better || a.occurredAt - b.occurredAt || a.id.localeCompare(b.id);
}

/**
 * Values stored with each Activity's details so an index can rank best
 * efforts without reading the whole history (APP-1860, ADR 0019). Written in
 * the same mutation as the Activity, so they never lag behind it.
 */
export type BestEffortRank = {
	sport: EnduranceSport;
	occurredAt: number;
	/** Runs only: the largest best-effort minimum the run reaches, else 0. */
	paceBandMeters?: number;
	/** Runs only, when distance and duration are above zero. */
	secondsPerKm?: number;
};

/** The run distance bands that hold best-effort candidates, longest first. */
export const BEST_EFFORT_PACE_BANDS = [
	...new Set(
		BEST_EFFORT_KINDS.map((kind) => RULES[kind])
			.filter((rule) => rule.sport === "running" && rule.minMeters > 0)
			.map((rule) => rule.minMeters),
	),
].sort((a, b) => b - a);

export function bestEffortRank(activity: {
	sport: EnduranceSport;
	occurredAt: number;
	distanceMeters: number;
	durationSeconds: number;
}): BestEffortRank {
	const { sport, occurredAt, distanceMeters, durationSeconds } = activity;
	if (sport !== "running") return { sport, occurredAt };
	const paceBandMeters =
		BEST_EFFORT_PACE_BANDS.find((band) => distanceMeters >= band) ?? 0;
	const secondsPerKm =
		distanceMeters > 0 && durationSeconds > 0
			? (durationSeconds * 1000) / distanceMeters
			: undefined;
	return { sport, occurredAt, paceBandMeters, secondsPerKm };
}

/**
 * Best efforts from whole activities only (ADR 0019): the best average pace
 * among runs of at least 5 km and of at least 10 km, and the longest ride.
 * Never partial splits. A kind appears only with at least two qualifying
 * activities. Computed on read, so an edit or delete corrects it at once.
 */
export function bestEfforts(
	activities: readonly BestEffortCandidate[],
): BestEffort[] {
	const found: BestEffort[] = [];
	for (const kind of BEST_EFFORT_KINDS) {
		const rule = RULES[kind];
		const qualifying = activities.filter(
			(item) =>
				item.sport === rule.sport &&
				item.distanceMeters > 0 &&
				item.durationSeconds > 0 &&
				item.distanceMeters >= rule.minMeters,
		);
		if (qualifying.length < BEST_EFFORT_MIN_QUALIFYING) continue;
		const best = qualifying.reduce((winner, item) =>
			compare(kind, item, winner) < 0 ? item : winner,
		);
		found.push({
			kind,
			id: best.id,
			sport: best.sport,
			occurredAt: best.occurredAt,
			distanceMeters: best.distanceMeters,
			durationSeconds: best.durationSeconds,
		});
	}
	return found;
}
