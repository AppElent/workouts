import type { SetType } from "@foundry/core";

/** Repeat copies performance into a free set, even with a plan still open. */
export function plannedTarget(
	next: { reps: number } | undefined,
	type: SetType,
	freeRepeat: boolean,
) {
	return !freeRepeat && type !== "warmup" && next && next.reps > 0
		? { plannedReps: next.reps }
		: {};
}
