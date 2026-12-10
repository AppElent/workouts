import { isTimedExercise, workingVolume } from "@foundry/core";
import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { resolveExercise } from "./exerciseCatalog";

/** The shape {@link sessionSummary} returns, for the queries' `returns`. */
export const sessionSummaryValidator = v.object({
	_id: v.id("workoutSessions"),
	date: v.number(),
	name: v.optional(v.string()),
	durationSeconds: v.number(),
	setCount: v.number(),
	volumeKg: v.number(),
});

/**
 * A finished Strength Session as Home and History list it (APP-1227): its
 * name (the routine's when unnamed), duration, logged Sets and work volume.
 */
export async function sessionSummary(
	ctx: QueryCtx,
	userId: string,
	session: Doc<"workoutSessions">,
	timed: Map<string, boolean>,
): Promise<Infer<typeof sessionSummaryValidator>> {
	const sets = await ctx.db
		.query("sets")
		.withIndex("by_session", (q) => q.eq("sessionId", session._id))
		.collect();
	for (const id of new Set(sets.map((set) => set.exerciseId)))
		if (!timed.has(id))
			timed.set(id, isTimedExercise(await resolveExercise(ctx, id, userId)));
	const routine = session.routineId
		? await ctx.db.get(session.routineId)
		: null;
	return {
		_id: session._id,
		date: session.date,
		name:
			session.name ?? (routine?.userId === userId ? routine.name : undefined),
		durationSeconds:
			session.endTime === undefined
				? 0
				: Math.max(0, Math.round((session.endTime - session.startTime) / 1000)),
		setCount: sets.filter((set) => set.setType !== "warmup").length,
		volumeKg: Math.round(workingVolume(sets, (id) => timed.get(id) ?? false)),
	};
}
