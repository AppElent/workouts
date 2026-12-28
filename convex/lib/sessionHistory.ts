import { isTimedExercise, pastRecord, workingVolume } from "@foundry/core";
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
	/** Absent when the session has more Sets than {@link WORK_SET_LIMIT}. */
	setCount: v.optional(v.number()),
	/** Absent when the session has more Sets than {@link WORK_SET_LIMIT}. */
	volumeKg: v.optional(v.number()),
});

/**
 * The most Sets a list reads per Strength Session for its work (APP-2053). A
 * 50-row page then reads at most about 10,000 Sets, well inside Convex's
 * document and byte read limits. A session with more Sets stays listed
 * without its work, so a partial total never reads as the whole.
 */
export const WORK_SET_LIMIT = 200;

type ResolvedExercise = Awaited<ReturnType<typeof resolveExercise>>;

/**
 * Exercises resolved once per query, shared across the sessions it reads. It
 * holds the lookups themselves, so sessions read in parallel share one.
 */
export type ExerciseCache = Map<string, Promise<ResolvedExercise>>;

/**
 * A Strength Session's logged work: working Sets, work volume, and how many of
 * its exercises set a new record against the references the session started
 * with (as `/summary` counts them with `pastRecord`). Pass `records: false`
 * to skip the record count. Reads at most {@link WORK_SET_LIMIT} Sets: a
 * session with more returns no work at all, as `{}`.
 */
export async function strengthWork(
	ctx: QueryCtx,
	userId: string,
	session: Doc<"workoutSessions">,
	exercises: ExerciseCache,
	{ records = true }: { records?: boolean } = {},
) {
	const sets = await ctx.db
		.query("sets")
		.withIndex("by_session", (q) => q.eq("sessionId", session._id))
		.take(WORK_SET_LIMIT + 1);
	if (sets.length > WORK_SET_LIMIT) return {};
	const ids = [...new Set(sets.map((set) => set.exerciseId))];
	for (const id of ids)
		if (!exercises.has(id)) exercises.set(id, resolveExercise(ctx, id, userId));
	const resolved = new Map(
		await Promise.all(
			ids.map(async (id) => [id, await exercises.get(id)] as const),
		),
	);
	const recordCount = records
		? ids.filter((id) =>
				pastRecord(
					sets.filter((set) => set.exerciseId === id),
					resolved.get(id),
					session.exercises?.find((entry) => entry.exerciseId === id)
						?.references,
				),
			).length
		: 0;
	return {
		setCount: sets.filter((set) => set.setType !== "warmup").length,
		volumeKg: Math.round(
			workingVolume(sets, (id) => isTimedExercise(resolved.get(id) ?? null)),
		),
		recordCount,
	};
}

/**
 * A finished Strength Session as Home and History list it (APP-1227): its
 * name (the routine's when unnamed), duration, logged Sets and work volume
 * (both absent for a session past {@link WORK_SET_LIMIT}).
 */
export async function sessionSummary(
	ctx: QueryCtx,
	userId: string,
	session: Doc<"workoutSessions">,
	exercises: ExerciseCache,
): Promise<Infer<typeof sessionSummaryValidator>> {
	const { setCount, volumeKg } = await strengthWork(
		ctx,
		userId,
		session,
		exercises,
		{ records: false },
	);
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
		setCount,
		volumeKg,
	};
}
