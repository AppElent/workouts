import {
	getWeightStep,
	isLoadedExercise,
	isTimedExercise,
	suggestNextLoad,
} from "@foundry/core";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, type QueryCtx, query } from "./_generated/server";
import { getOwned, requireOwned, requireUserId } from "./lib/auth";
import { appError } from "./lib/errors";
import { resolveExercise } from "./lib/exerciseCatalog";
import { following, getRotation, MAX_ROTATION_LENGTH } from "./lib/rotation";
import { loadUnit } from "./lib/validators";
import { loadSuggestionHistory } from "./sets";

const topSet = v.object({
	exerciseName: v.string(),
	weight: v.number(),
	unit: loadUnit,
	/** Reps, or seconds for a timed hold. */
	reps: v.number(),
	timed: v.boolean(),
	/** The load is added weight on a bodyweight exercise. */
	bodyweight: v.boolean(),
	/** From the next-load suggestion; false means the routine's own plan. */
	suggested: v.boolean(),
});

/**
 * The routine's top set for Next up (APP-1224): its first exercise, the main
 * lift. The heaviest set of that exercise's next-load suggestion (APP-1223),
 * the one the session will offer, or else the routine's planned load and reps.
 */
async function routineTopSet(
	ctx: QueryCtx,
	userId: string,
	routine: Doc<"routines">,
): Promise<typeof topSet.type | null> {
	const first = routine.exercises[0];
	if (!first) return null;
	const exercise = await resolveExercise(ctx, first.exerciseId, userId);
	if (!exercise) return null;
	const timed = isTimedExercise(exercise);
	const bodyweight = !isLoadedExercise(exercise);
	const base = { exerciseName: exercise.name, timed, bodyweight };
	const { sessions } = await loadSuggestionHistory(
		ctx,
		userId,
		exercise._id,
		undefined,
		routine._id,
	);
	const suggestion = suggestNextLoad({
		last: sessions[0] ?? null,
		before: sessions[1] ?? null,
		timed,
		bodyweight,
		stepKg: getWeightStep(exercise.equipment, exercise.weightIncrement),
	});
	const heaviest = suggestion?.sets.reduce<
		{ weight: number; reps: number } | undefined
	>((best, set) => (!best || set.weight > best.weight ? set : best), undefined);
	if (suggestion && heaviest)
		return { ...base, ...heaviest, unit: suggestion.unit, suggested: true };
	return {
		...base,
		weight: first.defaultWeight ?? 0,
		reps: first.defaultReps,
		unit: "kg",
		suggested: false,
	};
}

/**
 * The account's rotation, or null without one. `next` is null only when its
 * routine is gone, which deleting a routine prevents (`pruneRotation`).
 */
export const get = query({
	args: {},
	returns: v.union(
		v.null(),
		v.object({
			routineIds: v.array(v.id("routines")),
			nextIndex: v.number(),
			next: v.union(
				v.null(),
				v.object({
					routineId: v.id("routines"),
					name: v.string(),
					topSet: v.union(topSet, v.null()),
				}),
			),
		}),
	),
	handler: async (ctx) => {
		const userId = await requireUserId(ctx);
		const rotation = await getRotation(ctx, userId);
		if (!rotation) return null;
		const routineId = rotation.routineIds[rotation.nextIndex];
		const routine = routineId ? await getOwned(ctx, userId, routineId) : null;
		return {
			routineIds: rotation.routineIds,
			nextIndex: rotation.nextIndex,
			next: routine
				? {
						routineId: routine._id,
						name: routine.name,
						topSet: await routineTopSet(ctx, userId, routine),
					}
				: null,
		};
	},
});

/**
 * Replaces the rotation: the caller's routines in order (repeats allowed) and
 * the position of the next one. An empty list clears it.
 */
export const save = mutation({
	args: { routineIds: v.array(v.id("routines")), nextIndex: v.number() },
	returns: v.null(),
	handler: async (ctx, { routineIds, nextIndex }) => {
		const userId = await requireUserId(ctx);
		if (routineIds.length > MAX_ROTATION_LENGTH)
			throw appError("tooLarge", "routineIds");
		const existing = await getRotation(ctx, userId);
		if (routineIds.length === 0) {
			if (existing) await ctx.db.delete(existing._id);
			return null;
		}
		if (
			!Number.isInteger(nextIndex) ||
			nextIndex < 0 ||
			nextIndex >= routineIds.length
		)
			throw appError("invalid", "nextIndex");
		for (const id of new Set(routineIds)) await requireOwned(ctx, userId, id);
		if (existing) await ctx.db.patch(existing._id, { routineIds, nextIndex });
		else
			await ctx.db.insert("trainingRotations", {
				userId,
				routineIds,
				nextIndex,
			});
		return null;
	},
});

/**
 * Skips the next routine. `fromIndex` is the position the client showed, so a
 * double tap or a screen that missed an advance skips once. Returns the next
 * index after the call.
 */
export const skip = mutation({
	args: { fromIndex: v.number() },
	returns: v.number(),
	handler: async (ctx, { fromIndex }) => {
		const userId = await requireUserId(ctx);
		const rotation = await getRotation(ctx, userId);
		if (!rotation) throw appError("notFound");
		if (rotation.nextIndex !== fromIndex) return rotation.nextIndex;
		const nextIndex = following(fromIndex, rotation.routineIds.length);
		await ctx.db.patch(rotation._id, { nextIndex });
		return nextIndex;
	},
});
