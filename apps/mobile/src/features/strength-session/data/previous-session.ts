/** The live session compares with the latest completed match. History uses
 * workoutSessions.previous to restrict matches to dates before the selected session. */
import { toKg } from "@foundry/core";
import { api, type Doc, type Id } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";

const LOOKBACK = 50;

export { type SessionTotals, totalsOf } from "@foundry/core";

type SetLike = {
	exerciseId: string;
	weight: number;
	unit: "kg" | "lbs";
	reps: number;
	setType: string;
};

/**
 * The same set last time: the set of the same kind (warm-up or not) with this
 * number in the previous session, for "Last time" (APP-619). Past the last
 * one, the last one.
 */
export function previousSetOf(
	sets: readonly (SetLike & {
		setNumber: number;
		rpe?: number;
		loggedAt?: number;
	})[],
	exerciseId: string,
	number: number,
	warmup = false,
) {
	const same = previousSetsOf(sets, exerciseId).filter(
		(set) => (set.setType === "warmup") === warmup,
	);
	const set = same[number - 1] ?? same.at(-1);
	return set
		? {
				kg: toKg(set.weight, set.unit),
				reps: set.reps,
				rpe: set.rpe ?? null,
				date: set.loggedAt ?? null,
			}
		: null;
}

/** One exercise's sets in the previous session, in the order they were done. */
export function previousSetsOf<
	T extends SetLike & { setNumber: number; loggedAt?: number },
>(sets: readonly T[], exerciseId: string) {
	// Ties (two devices logged the same number) go by time, as the server's
	// plan from last time orders them (APP-884).
	return sets
		.filter((set) => set.exerciseId === exerciseId)
		.sort(
			(a, b) =>
				a.setNumber - b.setNumber || (a.loggedAt ?? 0) - (b.loggedAt ?? 0),
		);
}

/** Picks the comparison session: same routine first, else same name. */
export function pickPrevious(
	current: Pick<Doc<"workoutSessions">, "_id" | "routineId" | "name">,
	recent: readonly Doc<"workoutSessions">[],
) {
	const done = recent.filter(
		(session) => session._id !== current._id && session.status === "completed",
	);
	if (current.routineId)
		return done.find((session) => session.routineId === current.routineId);
	if (current.name)
		return done.find(
			(session) => !session.routineId && session.name === current.name,
		);
	return undefined;
}

export function usePreviousSession(
	current:
		| Pick<Doc<"workoutSessions">, "_id" | "routineId" | "name">
		| null
		| undefined,
) {
	const recent = useQuery(
		api.workoutSessions.listRecent,
		current ? { limit: LOOKBACK } : "skip",
	);
	const previous = current && recent ? pickPrevious(current, recent) : null;
	const sets = useQuery(
		api.sets.listForSession,
		previous ? { sessionId: previous._id as Id<"workoutSessions"> } : "skip",
	);
	if (!previous || !sets) return null;
	const durationSeconds =
		previous.endTime !== undefined
			? Math.round((previous.endTime - previous.startTime) / 1000)
			: null;
	return { date: previous.startTime, durationSeconds, sets };
}
