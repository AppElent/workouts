import {
	type LoadUnit,
	type SetType,
	validatePlannedExercise,
	validateRecordedTime,
	validateSetInput,
	validateSetNote,
} from "@foundry/core";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { requireOwned, requireUserId } from "./lib/auth";
import { setDocument } from "./lib/documents";
import { checked } from "./lib/errors";
import { findReceipt, withOperationReceipt } from "./lib/operationReceipt";
import {
	performanceReference,
	recalcStrengthReferences,
} from "./lib/strengthReferences";
import { ensureSessionExercise } from "./lib/strengthSession";
import { exerciseReference, loadUnit, setType } from "./lib/validators";

export const listForSession = query({
	args: { sessionId: v.id("workoutSessions") },
	returns: v.array(setDocument),
	handler: async (ctx, { sessionId }) => {
		const userId = await requireUserId(ctx);
		const sets = await ctx.db
			.query("sets")
			.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
			.collect();
		return sets.filter((s) => s.userId === userId);
	},
});

export const add = mutation({
	args: {
		operationId: v.string(),
		sessionId: v.id("workoutSessions"),
		exerciseId: exerciseReference,
		setNumber: v.number(),
		reps: v.number(),
		weight: v.number(),
		unit: loadUnit,
		rpe: v.optional(v.number()),
		/** Stored trimmed; empty means no note. */
		notes: v.optional(v.string()),
		setType,
		/** The reps the set was planned at, when it came from a plan. */
		plannedReps: v.optional(v.number()),
		/** When it was performed, for a session logged afterwards; defaults to now. */
		loggedAt: v.optional(v.number()),
	},
	returns: v.id("sets"),
	handler: async (ctx, { operationId, loggedAt, notes, ...input }) =>
		logSet(ctx, await requireUserId(ctx), {
			operationId,
			loggedAt,
			notes,
			...input,
		}),
});

/**
 * Logs one Set at most once per `operationId` (`strengthLogReceipts`). Shared
 * by the apps (`sets.add`) and a paired watch (`watchChanges`).
 */
export async function logSet(
	ctx: MutationCtx,
	userId: string,
	{
		operationId,
		loggedAt,
		notes,
		...input
	}: {
		operationId: string;
		sessionId: Id<"workoutSessions">;
		exerciseId: string;
		setNumber: number;
		reps: number;
		weight: number;
		unit: LoadUnit;
		rpe?: number;
		notes?: string;
		setType: SetType;
		plannedReps?: number;
		loggedAt?: number;
	},
) {
	// A coded rejection tells the client this operation did not commit, so it
	// may unlock the input; a transport failure keeps the operation id frozen.
	checked(validateSetInput(input));
	checked(validatePlannedExercise({ plannedReps: input.plannedReps }));
	const note = checked(validateSetNote(notes));
	// Left out without a note, so receipts from before notes still match.
	const values = note === undefined ? input : { ...input, notes: note };
	return withOperationReceipt(
		ctx,
		"strengthLogReceipts",
		{
			userId,
			operationId,
			payload: loggedAt === undefined ? values : { ...values, loggedAt },
		},
		async () => {
			const now = Date.now();
			if (loggedAt !== undefined) {
				const session = await requireOwned(ctx, userId, values.sessionId);
				checked(
					validateRecordedTime("loggedAt", loggedAt, now, session.startTime),
				);
			}
			const exerciseId = await ensureSessionExercise(
				ctx,
				userId,
				values.sessionId,
				values.exerciseId,
			);
			const set = { ...values, exerciseId, performanceVerified: true };
			const setId = await ctx.db.insert("sets", {
				...set,
				userId,
				loggedAt: loggedAt ?? now,
				...(await performanceReference(ctx, userId, set)),
			});
			await recalcStrengthReferences(ctx, userId, exerciseId);
			return setId;
		},
	);
}

export const getLogResult = query({
	args: { operationId: v.string() },
	returns: v.union(
		v.null(),
		v.object({
			setId: v.id("sets"),
			status: v.union(v.literal("saved"), v.literal("removed")),
		}),
	),
	handler: async (ctx, { operationId }) => {
		const userId = await requireUserId(ctx);
		const receipt = await findReceipt(
			ctx,
			"strengthLogReceipts",
			userId,
			operationId,
		);
		if (!receipt) return null;
		return {
			setId: receipt.setId,
			status: (await ctx.db.get(receipt.setId))
				? ("saved" as const)
				: ("removed" as const),
		};
	},
});

export const update = mutation({
	args: {
		id: v.id("sets"),
		reps: v.optional(v.number()),
		weight: v.optional(v.number()),
		unit: v.optional(loadUnit),
		rpe: v.optional(v.union(v.number(), v.null())),
		/** Omitted keeps the stored note; an empty string clears it. */
		notes: v.optional(v.string()),
		setType: v.optional(setType),
	},
	returns: v.null(),
	handler: async (ctx, { id, rpe, notes, ...values }) => {
		const userId = await requireUserId(ctx);
		checked(validateSetInput({ ...values, rpe }));
		const note = checked(validateSetNote(notes));
		const patch = {
			...values,
			...(rpe === undefined ? {} : { rpe: rpe ?? undefined }),
			...(notes === undefined ? {} : { notes: note }),
		};
		const set = await requireOwned(ctx, userId, id);
		await ctx.db.patch(id, {
			...patch,
			...(await performanceReference(ctx, userId, { ...set, ...patch })),
		});
		await recalcStrengthReferences(ctx, userId, set.exerciseId);
	},
});

export const getLastForExercise = query({
	args: {
		exerciseId: exerciseReference,
		excludeSessionId: v.optional(v.id("workoutSessions")),
	},
	returns: v.union(setDocument, v.null()),
	handler: async (ctx, { exerciseId, excludeSessionId }) => {
		const userId = await requireUserId(ctx);
		return latestSetForExercise(ctx, userId, exerciseId, excludeSessionId);
	},
});

/** How many previous sessions a next-load suggestion looks at: last time, and the one before for the two-miss reset. */
const SUGGESTION_SESSIONS = 2;

/**
 * What a next-load suggestion for this exercise in this session is computed
 * from (APP-1223, `suggestNextLoad` in `@foundry/core`): whether the session's
 * routine allows suggestions, and the exercise's sets and planned reps in the
 * last two other sessions that logged a working set for it, newest first.
 * `targetReps` holds one count per working set, 0 when it had no plan. A session without a routine, or whose routine was deleted,
 * suggests.
 */
export const suggestionHistory = query({
	args: { exerciseId: exerciseReference, sessionId: v.id("workoutSessions") },
	returns: v.object({
		enabled: v.boolean(),
		sessions: v.array(
			v.object({
				sets: v.array(
					v.object({
						weight: v.number(),
						unit: loadUnit,
						reps: v.number(),
						rpe: v.union(v.number(), v.null()),
						setType,
					}),
				),
				targetReps: v.union(v.array(v.number()), v.null()),
			}),
		),
	}),
	handler: async (ctx, { exerciseId, sessionId }) => {
		const userId = await requireUserId(ctx);
		const session = await requireOwned(ctx, userId, sessionId);
		return loadSuggestionHistory(
			ctx,
			userId,
			exerciseId,
			sessionId,
			session.routineId,
		);
	},
});

/** A repeat can need the same two sessions for many exercises. Read each once. */
export type SuggestionCache = Map<
	Id<"workoutSessions">,
	[Doc<"workoutSessions"> | null, Doc<"sets">[]]
>;
export async function loadSuggestionHistory(
	ctx: QueryCtx,
	userId: string,
	exerciseId: string,
	sessionId?: Id<"workoutSessions">,
	routineId?: Id<"routines">,
	cache?: SuggestionCache,
) {
	const routine = routineId ? await ctx.db.get(routineId) : null;
	const enabled = !(
		routine?.userId === userId && routine.loadSuggestions === false
	);
	if (!enabled) return { enabled, sessions: [] };
	const history = ctx.db
		.query("sets")
		.withIndex("by_user_exercise_logged_at", (q) =>
			q.eq("userId", userId).eq("exerciseId", exerciseId),
		)
		.order("desc");
	const ids: Id<"workoutSessions">[] = [];
	for await (const set of history) {
		// Before ADR 0012 routine targets could look like working sets.
		// Require verified performance, including zero-rep misses.
		if (
			set.performanceVerified !== true ||
			set.setType !== "working" ||
			set.sessionId === sessionId ||
			ids.includes(set.sessionId)
		)
			continue;
		ids.push(set.sessionId);
		if (ids.length === SUGGESTION_SESSIONS) break;
	}
	const sessions = await Promise.all(
		ids.map(async (id) => {
			const [previous, sets] =
				cache?.get(id) ??
				(await Promise.all([
					ctx.db.get(id),
					ctx.db
						.query("sets")
						.withIndex("by_session", (q) => q.eq("sessionId", id))
						.collect(),
				]));
			cache?.set(id, [previous, sets]);
			const planned = previous?.exercises?.find(
				(item) => item.exerciseId === exerciseId,
			)?.plannedSets;
			const own = sets
				.filter((set) => set.userId === userId && set.exerciseId === exerciseId)
				.sort((a, b) => a.setNumber - b.setNumber);
			// Sets logged before APP-1223 carry no planned reps: fall back to
			// the Planned Set at the same position among sets that are not
			// warm-ups, as the app maps them when it reopens a session. Once
			// any set of the session stored its planned reps, one without came
			// from no plan.
			const work = own.filter((set) => set.setType !== "warmup");
			// Legacy rows still occupy plan positions, but only verified rows
			// can supply performance or stored targets.
			const verified = own.filter((set) => set.performanceVerified === true);
			const stored = verified.some(
				(set) => set.setType !== "warmup" && set.plannedReps !== undefined,
			);
			const targetReps = work.flatMap((set, index) =>
				set.performanceVerified === true && set.setType === "working"
					? [set.plannedReps ?? (stored ? 0 : (planned?.[index]?.reps ?? 0))]
					: [],
			);
			return {
				sets: verified.map(({ weight, unit, reps, rpe, setType }) => ({
					weight,
					unit,
					reps,
					rpe: rpe ?? null,
					setType,
				})),
				targetReps: targetReps.some((reps) => reps > 0) ? targetReps : null,
			};
		}),
	);
	return { enabled, sessions };
}

/**
 * Sets of the last other session that logged this exercise, by set number.
 * Only builds older than #194 call this; delete it with `lib/legacyClients.ts`.
 */
export const getPreviousForExercise = query({
	args: { exerciseId: exerciseReference, sessionId: v.id("workoutSessions") },
	returns: v.array(setDocument),
	handler: async (ctx, { exerciseId, sessionId }) => {
		const userId = await requireUserId(ctx);
		const latest = await latestSetForExercise(
			ctx,
			userId,
			exerciseId,
			sessionId,
		);
		if (!latest) return [];
		const sets = await ctx.db
			.query("sets")
			.withIndex("by_session", (q) => q.eq("sessionId", latest.sessionId))
			.collect();
		return sets
			.filter((set) => set.userId === userId && set.exerciseId === exerciseId)
			.sort((a, b) => a.setNumber - b.setNumber);
	},
});

async function latestSetForExercise(
	ctx: QueryCtx,
	userId: string,
	exerciseId: string,
	excludeSessionId?: Id<"workoutSessions">,
) {
	const history = ctx.db
		.query("sets")
		.withIndex("by_user_exercise_logged_at", (q) =>
			q.eq("userId", userId).eq("exerciseId", exerciseId),
		)
		.order("desc");
	// Stops at the first eligible row, reading only the excluded session's rows
	// ahead of it, rather than loading the whole history.
	for await (const set of history)
		if (set.sessionId !== excludeSessionId) return set;
	return null;
}

export const remove = mutation({
	args: { id: v.id("sets") },
	returns: v.null(),
	handler: async (ctx, { id }) => {
		const userId = await requireUserId(ctx);
		const set = await requireOwned(ctx, userId, id);
		await ctx.db.delete(id);
		await recalcStrengthReferences(ctx, userId, set.exerciseId);
	},
});
