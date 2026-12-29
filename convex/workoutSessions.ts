import {
	getWeightStep,
	isLoadedExercise,
	isTimedExercise,
	SET_LIMITS,
	suggestedSetAt,
	suggestNextLoad,
} from "@foundry/core";
import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { getOwned, requireOwned, requireUserId } from "./lib/auth";
import { setDocument, workoutSessionDocument } from "./lib/documents";
import { appError } from "./lib/errors";
import { resolveExercise } from "./lib/exerciseCatalog";
import { legacyDiscardUnfinished } from "./lib/legacyClients";
import {
	readFinishedSessions,
	SESSION_READ_BYTES,
	sessionSummaries,
	sessionSummaryValidator,
} from "./lib/sessionHistory";
import { recalcStrengthReferences } from "./lib/strengthReferences";
import {
	addExerciseFromLastTime,
	ensureSessionExercise,
	finishSession,
	getActiveSession,
	planSessionExercise,
	startExerciseSession,
	startSession,
} from "./lib/strengthSession";
import { exerciseReference, loadUnit, plannedSet } from "./lib/validators";
import { MAX_ROUTINE_EXERCISES, MAX_ROUTINE_TOTAL_SETS } from "./routines";
import { loadSuggestionHistory, type SuggestionCache } from "./sets";

export const getActive = query({
	args: {},
	returns: v.union(workoutSessionDocument, v.null()),
	handler: async (ctx) => getActiveSession(ctx, await requireUserId(ctx)),
});

export const listRecent = query({
	args: { limit: v.optional(v.number()) },
	returns: v.array(workoutSessionDocument),
	handler: async (ctx, { limit = 5 }) => {
		const userId = await requireUserId(ctx);
		return ctx.db
			.query("workoutSessions")
			.withIndex("by_user_date", (q) => q.eq("userId", userId))
			.order("desc")
			.take(Math.min(limit, 50));
	},
});

/**
 * Home's recent sessions (APP-1227): the latest finished ones, newest first,
 * never active or cancelled, with sets and volume.
 */
export const listRecentFinished = query({
	args: { limit: v.optional(v.number()) },
	returns: v.array(sessionSummaryValidator),
	handler: async (ctx, { limit = 5 }) => {
		const userId = await requireUserId(ctx);
		// Within a byte budget, so older very large plans can't fail Home (APP-2283).
		const { sessions } = await readFinishedSessions(ctx, userId, {
			limit: Math.max(1, Math.min(limit, 50)),
		});
		return (await sessionSummaries(ctx, userId, sessions)).summaries;
	},
});

/** History (APP-1227): finished Strength Sessions, newest first, a page at a time. */
export const listHistory = query({
	args: { paginationOpts: paginationOptsValidator },
	returns: paginationResultValidator(sessionSummaryValidator),
	handler: async (ctx, { paginationOpts }) => {
		const userId = await requireUserId(ctx);
		const page = await ctx.db
			.query("workoutSessions")
			.withIndex("by_user_status_date", (q) =>
				q.eq("userId", userId).eq("status", "completed"),
			)
			.order("desc")
			.paginate({
				...paginationOpts,
				numItems: Math.max(1, Math.min(paginationOpts.numItems, 50)),
				// Older sessions can carry very large plans (APP-2283): past this
				// the backend asks the client to split the page.
				maximumBytesRead: SESSION_READ_BYTES,
			});
		// Past the read limit the client splits and asks again: read nothing
		// more (APP-2283).
		if (page.pageStatus === "SplitRequired") return { ...page, page: [] };
		const { summaries, complete } = await sessionSummaries(
			ctx,
			userId,
			page.page,
		);
		// Too little headroom for the routine names: have the client split.
		if (!complete && page.splitCursor)
			return { ...page, page: [], pageStatus: "SplitRequired" as const };
		return { ...page, page: summaries };
	},
});

/** How many finished sessions the Train hub scans at most (APP-1343). */
export const TRAIN_HUB_SCAN_LIMIT = 2000;

/**
 * The Train hub's History count and each routine's last finished session
 * (APP-1343). One pass over the user's finished sessions, newest first, capped
 * at {@link TRAIN_HUB_SCAN_LIMIT}; `capped` says the count stopped there.
 */
export const trainHubSummary = query({
	args: {},
	returns: v.object({
		finishedCount: v.number(),
		capped: v.boolean(),
		routines: v.array(
			v.object({ routineId: v.id("routines"), lastFinishedAt: v.number() }),
		),
	}),
	handler: async (ctx) => {
		const userId = await requireUserId(ctx);
		const sessions = await ctx.db
			.query("workoutSessions")
			.withIndex("by_user_status_date", (q) =>
				q.eq("userId", userId).eq("status", "completed"),
			)
			.order("desc")
			.take(TRAIN_HUB_SCAN_LIMIT + 1);
		const capped = sessions.length > TRAIN_HUB_SCAN_LIMIT;
		const lastFinished = new Map<Id<"routines">, number>();
		for (const session of sessions.slice(0, TRAIN_HUB_SCAN_LIMIT)) {
			if (session.routineId && !lastFinished.has(session.routineId))
				lastFinished.set(session.routineId, session.endTime ?? session.date);
		}
		return {
			finishedCount: Math.min(sessions.length, TRAIN_HUB_SCAN_LIMIT),
			capped,
			routines: [...lastFinished].map(([routineId, lastFinishedAt]) => ({
				routineId,
				lastFinishedAt,
			})),
		};
	},
});

export const getById = query({
	args: { id: v.id("workoutSessions") },
	returns: v.union(workoutSessionDocument, v.null()),
	handler: async (ctx, { id }) => getOwned(ctx, await requireUserId(ctx), id),
});

export const create = mutation({
	args: {
		name: v.optional(v.string()),
		/** For a session logged afterwards; defaults to now. */
		startTime: v.optional(v.number()),
		/**
		 * Starts the session with this one exercise (Train now): named after it
		 * unless `name` is given, planned from last time's working Sets.
		 */
		exerciseId: v.optional(exerciseReference),
	},
	returns: v.id("workoutSessions"),
	handler: async (ctx, { name, startTime, exerciseId }) => {
		const userId = await requireUserId(ctx);
		if (exerciseId !== undefined) {
			if (startTime !== undefined) throw appError("invalid", "startTime");
			return startExerciseSession(ctx, userId, exerciseId, name);
		}
		return startSession(ctx, userId, { name, startTime, prescriptions: [] });
	},
});

export const addExercise = mutation({
	args: {
		sessionId: v.id("workoutSessions"),
		exerciseId: exerciseReference,
		/**
		 * Train now (APP-884): an exercise new to the session is planned from
		 * last time's working Sets, as a session started for it is.
		 */
		planFromLastTime: v.optional(v.boolean()),
	},
	returns: exerciseReference,
	handler: async (ctx, { sessionId, exerciseId, planFromLastTime }) => {
		const userId = await requireUserId(ctx);
		return planFromLastTime
			? addExerciseFromLastTime(ctx, userId, sessionId, exerciseId)
			: ensureSessionExercise(ctx, userId, sessionId, exerciseId);
	},
});

/**
 * Replaces the Planned Sets of one exercise in an active session; each target
 * is a load or a percentage of the session's 1RM for that exercise.
 */
export const planExercise = mutation({
	args: {
		sessionId: v.id("workoutSessions"),
		exerciseId: exerciseReference,
		unit: loadUnit,
		plannedSets: v.array(
			v.object({
				reps: v.number(),
				weight: v.optional(v.number()),
				percentOfOneRepMax: v.optional(v.number()),
			}),
		),
	},
	returns: v.object({
		exerciseId: exerciseReference,
		plannedSets: v.array(plannedSet),
		oneRepMax: v.union(
			v.null(),
			v.object({
				value: v.number(),
				unit: loadUnit,
				kind: v.union(v.literal("manual"), v.literal("measured")),
			}),
		),
	}),
	handler: async (ctx, { sessionId, exerciseId, unit, plannedSets }) =>
		planSessionExercise(
			ctx,
			await requireUserId(ctx),
			sessionId,
			exerciseId,
			unit,
			plannedSets,
		),
});

export const finish = mutation({
	args: {
		id: v.id("workoutSessions"),
		discardUnfinished: legacyDiscardUnfinished,
		/** For a session logged afterwards; defaults to now. */
		endTime: v.optional(v.number()),
	},
	returns: v.null(),
	handler: async (ctx, { id, endTime }) => {
		await finishSession(ctx, await requireUserId(ctx), id, endTime);
	},
});

export const cancel = mutation({
	args: { id: v.id("workoutSessions") },
	returns: v.null(),
	handler: async (ctx, { id }) => {
		const session = await requireOwned(ctx, await requireUserId(ctx), id);
		if (session.status === "cancelled") return;
		if (session.status !== "active") throw appError("sessionEnded");
		await ctx.db.patch(id, { status: "cancelled", endTime: Date.now() });
	},
});

export const remove = mutation({
	args: { id: v.id("workoutSessions") },
	returns: v.null(),
	handler: async (ctx, { id }) => {
		const userId = await requireUserId(ctx);
		await requireOwned(ctx, userId, id);
		const wodResults = await ctx.db
			.query("wodResults")
			.withIndex("by_session", (q) => q.eq("sessionId", id))
			.collect();
		for (const result of wodResults) await ctx.db.delete(result._id);
		const sets = await ctx.db
			.query("sets")
			.withIndex("by_session", (q) => q.eq("sessionId", id))
			.collect();
		for (const set of sets) await ctx.db.delete(set._id);
		for (const exerciseId of new Set(sets.map((set) => set.exerciseId)))
			await recalcStrengthReferences(ctx, userId, exerciseId);
		await ctx.db.delete(id);
	},
});

/** Anchor the recap at the selected date, even deep in history. */
export const previous = query({
	args: { id: v.id("workoutSessions") },
	returns: v.union(
		v.null(),
		v.object({
			date: v.number(),
			durationSeconds: v.union(v.number(), v.null()),
			sets: v.array(setDocument),
		}),
	),
	handler: async (ctx, { id }) => {
		const userId = await requireUserId(ctx);
		const source = await getOwned(ctx, userId, id);
		if (!source || !(source.routineId || source.name)) return null;
		const recent = await ctx.db
			.query("workoutSessions")
			.withIndex("by_user_status_date", (q) =>
				q
					.eq("userId", userId)
					.eq("status", "completed")
					.lt("date", source.date),
			)
			.order("desc")
			.take(50);
		const prior = recent.find((s) =>
			source.routineId
				? s.routineId === source.routineId
				: !s.routineId && s.name === source.name,
		);
		if (!prior) return null;
		const sets = await ctx.db
			.query("sets")
			.withIndex("by_session", (q) => q.eq("sessionId", prior._id))
			.collect();
		return {
			date: prior.startTime,
			durationSeconds:
				prior.endTime === undefined
					? null
					: Math.round((prior.endTime - prior.startTime) / 1000),
			sets: sets.filter(
				(s) => s.userId === userId && s.performanceVerified === true,
			),
		};
	},
});

export const rename = mutation({
	args: { id: v.id("workoutSessions"), name: v.string() },
	returns: v.null(),
	handler: async (ctx, { id, name }) => {
		const source = await requireOwned(ctx, await requireUserId(ctx), id);
		if (source.status === "active" || !name.trim() || name.trim().length > 200)
			throw appError("invalid", "name");
		await ctx.db.patch(id, { name: name.trim() });
		return null;
	},
});

export const repeat = mutation({
	args: { id: v.id("workoutSessions") },
	returns: v.object({
		sessionId: v.id("workoutSessions"),
		existing: v.boolean(),
	}),
	handler: async (ctx, { id }) => {
		const userId = await requireUserId(ctx);
		const source = await requireOwned(ctx, userId, id);
		const active = await getActiveSession(ctx, userId);
		if (active) return { sessionId: active._id, existing: true };
		const sets = (
			await ctx.db
				.query("sets")
				.withIndex("by_session", (q) => q.eq("sessionId", id))
				.collect()
		)
			.filter((s) => s.userId === userId)
			.sort((a, b) => a.loggedAt - b.loggedAt);
		const ids = new Set([
			...(source.exercises ?? []).map((e) => e.exerciseId),
			...sets.map((s) => s.exerciseId),
		]);
		const work = sets.filter(
			(s) => s.setType !== "warmup" && s.performanceVerified === true,
		);
		let totalSets = 0;
		const cache: SuggestionCache = new Map([[id, [source, sets]]]);
		const prescriptions = [];
		for (const exerciseId of ids) {
			const exercise = await resolveExercise(ctx, exerciseId, userId);
			// Removing a personal exercise leaves its old membership in history.
			if (!exercise) continue;
			if (prescriptions.length >= MAX_ROUTINE_EXERCISES)
				throw appError("sessionTooLarge", "exercises");
			const mine = work
				.filter((s) => s.exerciseId === exerciseId)
				.sort((a, b) => a.setNumber - b.setNumber);
			totalSets += mine.length;
			if (
				mine.length > SET_LIMITS.plannedSets.max ||
				totalSets > MAX_ROUTINE_TOTAL_SETS
			)
				throw appError("sessionTooLarge", "plannedSets");
			const { sessions } = mine.some((s) => s.setType === "working")
				? await loadSuggestionHistory(
						ctx,
						userId,
						exerciseId,
						undefined,
						source.routineId,
						cache,
					)
				: { sessions: [] };
			const timed = isTimedExercise(exercise);
			const loaded = isLoadedExercise(exercise);
			const suggestion = suggestNextLoad({
				last: sessions[0] ?? null,
				before: sessions[1] ?? null,
				timed,
				bodyweight: !loaded,
				stepKg: getWeightStep(exercise.equipment, exercise.weightIncrement),
			});
			let index = 0;
			const targets = mine.map(({ setType, weight, reps, unit }) => {
				const next =
					setType === "working" && suggestion
						? suggestedSetAt(suggestion, index++)
						: undefined;
				if (
					next &&
					suggestion &&
					next.reps <= SET_LIMITS.plannedReps.max &&
					next.weight <= SET_LIMITS.plannedWeight.max &&
					(!loaded || next.weight > 0)
				)
					return { ...next, unit: suggestion.unit };
				return { weight, reps, unit };
			});
			prescriptions.push({ exerciseId, targets });
		}
		if (!prescriptions.length) throw appError("notFound", "exerciseId");
		const sessionId = await startSession(ctx, userId, {
			name: source.name,
			routineId: source.routineId,
			prescriptions,
		});
		return { sessionId, existing: false };
	},
});
