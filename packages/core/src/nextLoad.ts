import { roundLoad } from "./oneRepMax";
import type { SetType } from "./strength";
import { convertLoad, type LoadUnit } from "./units";

/**
 * Next-load suggestions (APP-1223): what to plan for an exercise from how its
 * previous sessions went. Pure; the session decides where a suggestion shows
 * and only ever fills Planned Sets with it (ADR 0012).
 */

/** One logged set of a previous session. */
export interface NextLoadSet {
	weight: number;
	unit: LoadUnit;
	/** Reps, or seconds for a timed hold. */
	reps: number;
	rpe?: number | null;
	setType: SetType;
}
/** One previous session of the exercise. */
export interface NextLoadSession {
	sets: NextLoadSet[];
	/**
	 * The reps each working set was planned at, by working-set position. Absent,
	 * short or 0: a set is judged against the session's first working set.
	 * Warm-up, drop and failure sets are never judged.
	 */
	targetReps?: readonly number[] | null;
}
export interface NextLoadInput {
	/** The latest previous session; null when there is none. */
	last: NextLoadSession | null;
	/** The session before it, for the two-miss reset. */
	before?: NextLoadSession | null;
	/** The set's count is held seconds, not reps. */
	timed: boolean;
	/** The load is added weight (a bodyweight exercise). */
	bodyweight: boolean;
	/** The exercise's kg increment; pounds always step by 5 lb. */
	stepKg: number;
}
export type NextLoadKind = "increase" | "hold" | "reset";
export interface NextLoadSuggestion {
	kind: NextLoadKind;
	/** The unit `sets` are in: the unit last time was logged in. */
	unit: LoadUnit;
	/** The suggested target per working-set position; drop and failure sets have none. */
	sets: { weight: number; reps: number }[];
}

/** RPE at or below this counts as a set with reps to spare. */
export const NEXT_LOAD_MAX_RPE = 8;
/** A reset takes this share off the load after two misses at the same load. */
export const NEXT_LOAD_RESET = 0.1;
/** A timed hold that went well grows by this many seconds. */
export const NEXT_LOAD_HOLD_SECONDS = 5;
const LB_STEP = 5;
const EPSILON_KG = 0.01;

/** The sets judged for hit or miss: working sets only, by working-set position. */
const judged = (session: NextLoadSession) =>
	session.sets.filter((set) => set.setType === "working");
/**
 * The judged sets, each with the reps it was planned at (0 without a plan),
 * the reps it is judged against and whether it missed them.
 */
function results(session: NextLoadSession) {
	const sets = judged(session);
	const first = sets[0]?.reps ?? 0;
	return sets.map((set, index) => {
		const planned = session.targetReps?.[index] ?? 0;
		const target = planned > 0 ? planned : first;
		// No reps at all is a miss, also when nothing says what was planned.
		return { set, planned, target, missed: set.reps < Math.max(target, 1) };
	});
}
const hard = (session: NextLoadSession) =>
	judged(session).some(
		(set) =>
			set.rpe !== undefined && set.rpe !== null && set.rpe > NEXT_LOAD_MAX_RPE,
	);
/** The loads a session missed at, in kg. */
const missedKg = (session: NextLoadSession) =>
	results(session)
		.filter((result) => result.missed)
		.map(({ set }) => convertLoad(set.weight, set.unit, "kg"));

/**
 * The next target for an exercise from its previous session's sets:
 * - **increase** when every working set hit its reps at RPE 8 or below (reps
 *   alone when RPE is missing): the equipment increment, 5 lb in pounds, or
 *   5 seconds for a timed hold. A bodyweight exercise without added load adds
 *   one rep instead.
 * - **hold** after a miss, or when a set was harder than RPE 8.
 * - **reset** after two sessions in a row that missed at the same load: 10%
 *   off, rounded to the increment (10% off the seconds, in fives, for a hold).
 *   Without added load there is nothing to take off, so it holds.
 * The reps stay as planned, after a miss and after beating them; without a
 * plan a hit repeats the reps reached. A hold, or bodyweight without added
 * load, grows from the count reached, since the count is what progresses. Only working sets count: drop, failure
 * and warm-up sets are never judged.
 * Null without a previous working set, or when a miss leaves no reps to plan.
 */
export function suggestNextLoad(
	input: NextLoadInput,
): NextLoadSuggestion | null {
	const { last, before } = input;
	if (!last) return null;
	const outcome = results(last);
	const first = outcome[0];
	if (!first) return null;
	const unit = first.set.unit;
	const missedLast = missedKg(last);
	let kind: NextLoadKind;
	if (missedLast.length > 0) {
		const missedBefore = before ? missedKg(before) : [];
		const twice = missedLast.some((load) =>
			missedBefore.some((other) => Math.abs(other - load) < EPSILON_KG),
		);
		kind = twice ? "reset" : "hold";
	} else kind = hard(last) ? "hold" : "increase";

	// When only the count can grow (a hold, or bodyweight without added load),
	// an increase builds on what was done; otherwise a plan keeps its reps,
	// also on a hold for RPE. After a miss the reps stay as planned (or as the
	// first working set did, without a plan).
	const countGrows =
		kind === "increase" &&
		(input.timed ||
			(input.bodyweight && outcome.every(({ set }) => set.weight <= 0)));
	const sets = outcome.map(({ set, planned, target }) => ({
		weight: convertLoad(set.weight, set.unit, unit),
		reps:
			missedLast.length > 0
				? target
				: planned > 0 && !countGrows
					? planned
					: set.reps,
	}));
	if (sets.some((set) => set.reps < 1)) return null;
	const step = unit === "lbs" ? LB_STEP : input.stepKg;
	const unloaded = sets.every((set) => set.weight <= 0);

	if (kind === "hold") return { kind, unit, sets };
	if (input.timed) {
		const seconds = (reps: number) =>
			kind === "increase"
				? reps + NEXT_LOAD_HOLD_SECONDS
				: Math.max(
						NEXT_LOAD_HOLD_SECONDS,
						Math.round(
							(reps * (1 - NEXT_LOAD_RESET)) / NEXT_LOAD_HOLD_SECONDS,
						) * NEXT_LOAD_HOLD_SECONDS,
					);
		return {
			kind,
			unit,
			sets: sets.map((set) => ({ ...set, reps: seconds(set.reps) })),
		};
	}
	if (input.bodyweight && unloaded)
		return kind === "increase"
			? {
					kind,
					unit,
					sets: sets.map((set) => ({ ...set, reps: set.reps + 1 })),
				}
			: { kind: "hold", unit, sets };
	const weight = (load: number) => {
		if (kind === "increase") return roundLoad(load + step, step);
		const lower = roundLoad(load * (1 - NEXT_LOAD_RESET), step);
		// Rounding must never land back on the load that missed twice.
		return Math.max(0, lower < load ? lower : roundLoad(load - step, step));
	};
	return {
		kind,
		unit,
		sets: sets.map((set) => ({ ...set, weight: weight(set.weight) })),
	};
}

/** The suggestion for one working-set position; extra positions repeat the last. */
export function suggestedSetAt(
	suggestion: NextLoadSuggestion,
	position: number,
): { weight: number; reps: number } | undefined {
	return (
		suggestion.sets[Math.min(position, suggestion.sets.length - 1)] ?? undefined
	);
}
