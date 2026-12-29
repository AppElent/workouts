import { MAX_ROTATION_LENGTH, SET_LIMITS } from "@foundry/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** The most routines a rotation holds (APP-1224); shared with the editors. */
export { MAX_ROTATION_LENGTH };

export function getRotation(
	ctx: Pick<QueryCtx, "db">,
	userId: string,
): Promise<Doc<"trainingRotations"> | null> {
	return ctx.db
		.query("trainingRotations")
		.withIndex("by_user", (q) => q.eq("userId", userId))
		.unique();
}

/** The position after `index`, wrapping to the start. */
export const following = (index: number, length: number) =>
	(index + 1) % length;

/**
 * Moves the rotation on when a finished session came from its next routine.
 * Called once per finish: `finishSession` returns early for a session that
 * was already finished, so a retry never advances twice.
 */
export async function advanceRotation(
	ctx: MutationCtx,
	userId: string,
	routineId: Id<"routines"> | undefined,
) {
	if (!routineId) return;
	const rotation = await getRotation(ctx, userId);
	if (!rotation || rotation.routineIds[rotation.nextIndex] !== routineId)
		return;
	await ctx.db.patch(rotation._id, {
		nextIndex: following(rotation.nextIndex, rotation.routineIds.length),
	});
}

/**
 * Removes every occurrence of a deleted routine. The next index keeps
 * pointing at the same next routine, or at the one after a removed next
 * routine, wrapping; an emptied rotation is deleted.
 */
export async function pruneRotation(
	ctx: MutationCtx,
	userId: string,
	routineId: Id<"routines">,
) {
	const rotation = await getRotation(ctx, userId);
	if (!rotation?.routineIds.includes(routineId)) return;
	const routineIds = rotation.routineIds.filter((id) => id !== routineId);
	if (routineIds.length === 0) {
		await ctx.db.delete(rotation._id);
		return;
	}
	const removedBefore = rotation.routineIds
		.slice(0, rotation.nextIndex)
		.filter((id) => id === routineId).length;
	const nextIndex = rotation.nextIndex - removedBefore;
	await ctx.db.patch(rotation._id, {
		routineIds,
		nextIndex: nextIndex < routineIds.length ? nextIndex : 0,
	});
}

/**
 * Whether a next-load suggestion is a set the session could plan: the limits
 * `workoutSessions.repeat` applies, at least one rep, and a load above zero
 * for a loaded exercise.
 */
export function acceptsSuggestion(
	set: { weight: number; reps: number },
	loaded: boolean,
) {
	return (
		Number.isFinite(set.weight) &&
		Number.isInteger(set.reps) &&
		set.reps >= 1 &&
		set.reps <= SET_LIMITS.plannedReps.max &&
		set.weight >= SET_LIMITS.plannedWeight.min &&
		set.weight <= SET_LIMITS.plannedWeight.max &&
		(!loaded || set.weight > 0)
	);
}
