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
	 * The reps each working set was planned at, by position. Absent or short:
	 * a set is judged against the session's first working set.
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
	/** The suggested target per working-set position. */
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

const workSets = (session: NextLoadSession) =>
	session.sets.filter((set) => set.setType !== "warmup");
/** The sets judged for hit or miss: working sets, or every work set without any. */
function judged(session: NextLoadSession) {
	const work = workSets(session);
	const indexed = work.map((set, index) => ({ set, index }));
	const working = indexed.filter(({ set }) => set.setType === "working");
	return working.length > 0 ? working : indexed;
}
function missed(session: NextLoadSession) {
	const work = workSets(session);
	const first = work[0]?.reps ?? 0;
	return judged(session).some(({ set, index }) => {
		const target = session.targetReps?.[index];
		return set.reps < (target !== undefined && target > 0 ? target : first);
	});
}
const hard = (session: NextLoadSession) =>
	judged(session).some(
		({ set }) =>
			set.rpe !== undefined && set.rpe !== null && set.rpe > NEXT_LOAD_MAX_RPE,
	);
const topKg = (session: NextLoadSession) =>
	Math.max(
		...workSets(session).map((set) => convertLoad(set.weight, set.unit, "kg")),
	);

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
 * Null without a previous working set.
 */
export function suggestNextLoad(
	input: NextLoadInput,
): NextLoadSuggestion | null {
	const { last, before } = input;
	if (!last) return null;
	const work = workSets(last);
	const first = work[0];
	if (!first) return null;
	const unit = first.unit;
	const sets = work.map((set) => ({
		weight: convertLoad(set.weight, set.unit, unit),
		reps: set.reps,
	}));
	const step = unit === "lbs" ? LB_STEP : input.stepKg;
	const unloaded = sets.every((set) => set.weight <= 0);

	let kind: NextLoadKind;
	if (missed(last)) {
		const twice =
			before &&
			workSets(before).length > 0 &&
			missed(before) &&
			Math.abs(topKg(before) - topKg(last)) < EPSILON_KG;
		kind = twice ? "reset" : "hold";
	} else kind = hard(last) ? "hold" : "increase";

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
