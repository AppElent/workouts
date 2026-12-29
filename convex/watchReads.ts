/**
 * What a paired Apple Watch reads (APP-1179, `docs/contracts/watch-api.md`).
 * Each query resolves the key again, so a revoked key reads nothing, and
 * answers only its own person's rows.
 */
import {
	convertLoad,
	exerciseMeasure,
	getWeightStep,
	goalBounds,
	type IsoDate,
	isoDateAt,
	isRealIsoDate,
	isTimedExercise,
	type LoadUnit,
	totalNutrients,
	weekStartMonday,
	workingVolume,
} from "@foundry/core";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalQuery, type QueryCtx } from "./_generated/server";
import { resolveExercise } from "./lib/exerciseCatalog";
import { readGoalHistory } from "./lib/goalHistory";
import { getRotation } from "./lib/rotation";
import { getActiveSession } from "./lib/strengthSession";
import { resolveWatch } from "./watch";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_UTC_OFFSET_MINUTES = 14 * 60;
const RECENT_EXERCISES = 12;
const LB_STEP = 5;

const readArgs = {
	keyHash: v.string(),
	date: v.optional(v.string()),
	utcOffsetMinutes: v.optional(v.number()),
	now: v.number(),
};

type Refused = { ok: false; reason: "not-signed-in" };
const refused: Refused = { ok: false, reason: "not-signed-in" };

/** The watch's day and offset, falling back to the UTC day. */
export function watchDay(
	now: number,
	date: string | undefined,
	utcOffsetMinutes: number | undefined,
): { date: IsoDate; offset: number } | null {
	const offset = utcOffsetMinutes ?? 0;
	if (!Number.isInteger(offset) || Math.abs(offset) > MAX_UTC_OFFSET_MINUTES)
		return null;
	if (date === undefined) return { date: isoDateAt(now, offset), offset };
	return isRealIsoDate(date) ? { date, offset } : null;
}

/** The instant a local calendar day starts. */
function dayStart(date: IsoDate, offset: number) {
	return Date.parse(`${date}T00:00:00Z`) - offset * 60_000;
}

async function exerciseInfo(ctx: QueryCtx, userId: string, id: string) {
	const exercise = await resolveExercise(ctx, id, userId);
	return {
		name: exercise?.name ?? "Unknown",
		equipment: exercise?.equipment ?? "barbell",
		weightIncrement: exercise?.weightIncrement,
		measure: exerciseMeasure(exercise),
		timed: isTimedExercise(exercise),
	};
}

function inUnit(weight: number, from: LoadUnit, to: LoadUnit) {
	return from === to
		? weight
		: Math.round(convertLoad(weight, from, to) * 100) / 100;
}

// -- home ---------------------------------------------------------------------

export const home = internalQuery({
	args: readArgs,
	handler: async (ctx, { keyHash, date, utcOffsetMinutes, now }) => {
		const device = await resolveWatch(ctx, keyHash);
		if (!device) return refused;
		const day = watchDay(now, date, utcOffsetMinutes);
		if (!day) return { ok: false as const, reason: "bad-request" as const };
		const { userId } = device;

		const active = await getActiveSession(ctx, userId);
		const session = active && {
			id: active._id,
			name: active.name ?? null,
			startedAt: active.startTime,
			setsLogged: (
				await ctx.db
					.query("sets")
					.withIndex("by_session", (q) => q.eq("sessionId", active._id))
					.collect()
			).length,
		};

		const entries = await ctx.db
			.query("nutritionDiaryEntries")
			.withIndex("by_user_date", (q) =>
				q.eq("userId", userId).eq("date", day.date),
			)
			.collect();
		const totals = totalNutrients(entries);
		const { goals } = (await readGoalHistory(ctx, userId, day.date, day.date))(
			day.date,
		);
		const goalOf = (nutrient: "energy" | "protein") => {
			const { min, max } = goalBounds(goals, [nutrient])[0] ?? {};
			// As the phone's diary: what is left counts toward the maximum of a range.
			const goal = max ?? min;
			if (goal === undefined) return null;
			const { amount, qualified, incomplete } = totals[nutrient];
			return {
				goal,
				direction: max === undefined ? ("min" as const) : ("max" as const),
				eaten: Math.round(amount),
				left: Math.round(goal - amount),
				approximate: qualified,
				incomplete,
			};
		};

		const from = weekStartMonday(day.date);
		const start = dayStart(from, day.offset);
		const end = dayStart(day.date, day.offset) + DAY_MS;
		const sessions = await ctx.db
			.query("workoutSessions")
			.withIndex("by_user_status_date", (q) =>
				q
					.eq("userId", userId)
					.eq("status", "completed")
					.gte("date", start)
					.lt("date", end),
			)
			.collect();
		const weekSets: Doc<"sets">[] = [];
		for (const each of sessions)
			weekSets.push(
				...(await ctx.db
					.query("sets")
					.withIndex("by_session", (q) => q.eq("sessionId", each._id))
					.collect()),
			);
		const timed = new Map<string, boolean>();
		for (const id of new Set(weekSets.map((set) => set.exerciseId)))
			timed.set(id, (await exerciseInfo(ctx, userId, id)).timed);
		const endurance = async (sport: "running" | "cycling") => {
			const rows = await ctx.db
				.query("activities")
				.withIndex("by_user_sport_occurred_at", (q) =>
					q
						.eq("userId", userId)
						.eq("sport", sport)
						.gte("occurredAt", start)
						.lt("occurredAt", end),
				)
				.collect();
			let meters = 0;
			for (const row of rows) {
				const detail = await ctx.db
					.query("enduranceActivityDetails")
					.withIndex("by_activity", (q) => q.eq("activityId", row._id))
					.first();
				meters += detail?.distanceMeters ?? 0;
			}
			return { count: rows.length, meters: Math.round(meters) };
		};
		const [runs, rides] = await Promise.all([
			endurance("running"),
			endurance("cycling"),
		]);

		const todayStart = dayStart(day.date, day.offset);
		return {
			ok: true as const,
			data: {
				version: 1,
				session,
				nutrition: {
					date: day.date,
					energy: goalOf("energy"),
					protein: goalOf("protein"),
				},
				week: {
					from,
					sessions: sessions.length,
					volumeKg: Math.round(
						workingVolume(weekSets, (id) => timed.get(id) ?? false),
					),
					runs: runs.count,
					runMeters: runs.meters,
					rides: rides.count,
					rideMeters: rides.meters,
				},
				nextRoutine: await nextRoutine(ctx, userId, todayStart),
				doneRoutine: await doneRoutine(
					ctx,
					sessions.filter((each) => each.startTime >= todayStart),
				),
			},
		};
	},
});

/**
 * The rotation's next routine with its position (APP-2210), or without a
 * rotation the routine not done longest, never-done first.
 */
async function nextRoutine(ctx: QueryCtx, userId: string, todayStart: number) {
	const routines = await routinesWithLastDone(ctx, userId);
	if (routines.length === 0) return null;
	const rotation = await getRotation(ctx, userId);
	const inRotation =
		rotation &&
		routines.find(
			(routine) => routine.id === rotation.routineIds[rotation.nextIndex],
		);
	const [next] = inRotation
		? [inRotation]
		: [...routines].sort((a, b) => (a.lastDoneAt ?? -1) - (b.lastDoneAt ?? -1));
	return {
		...next,
		doneToday: next.lastDoneAt !== null && next.lastDoneAt >= todayStart,
		...(rotation && inRotation
			? {
					rotation: {
						position: rotation.nextIndex + 1,
						total: rotation.routineIds.length,
					},
				}
			: {}),
	};
}

/** The routine done last among today's finished sessions, with its length. */
async function doneRoutine(
	ctx: QueryCtx,
	today: readonly Doc<"workoutSessions">[],
) {
	const newest = [...today].sort((a, b) => b.startTime - a.startTime);
	for (const session of newest) {
		const routine = session.routineId && (await ctx.db.get(session.routineId));
		if (!routine) continue;
		return {
			id: routine._id,
			name: routine.name,
			minutes:
				session.endTime === undefined
					? null
					: Math.max(
							0,
							Math.floor((session.endTime - session.startTime) / 60_000),
						),
		};
	}
	return null;
}

async function routinesWithLastDone(ctx: QueryCtx, userId: string) {
	const routines = await ctx.db
		.query("routines")
		.withIndex("by_user", (q) => q.eq("userId", userId))
		.order("desc")
		.collect();
	const lastDone = new Map<string, number>();
	// Recent finished sessions name their routine; older ones count as never.
	const recent = await ctx.db
		.query("workoutSessions")
		.withIndex("by_user_status_date", (q) =>
			q.eq("userId", userId).eq("status", "completed"),
		)
		.order("desc")
		.take(200);
	for (const session of recent)
		if (session.routineId && !lastDone.has(session.routineId))
			lastDone.set(session.routineId, session.startTime);
	return routines.map((routine) => ({
		id: routine._id,
		name: routine.name,
		exerciseCount: routine.exercises.length,
		lastDoneAt: lastDone.get(routine._id) ?? null,
	}));
}

// -- session ------------------------------------------------------------------

export const session = internalQuery({
	args: readArgs,
	handler: async (ctx, { keyHash }) => {
		const device = await resolveWatch(ctx, keyHash);
		if (!device) return refused;
		const { userId } = device;
		const active = await getActiveSession(ctx, userId);
		if (!active)
			return { ok: true as const, data: { version: 1, session: null } };

		const sets = (
			await ctx.db
				.query("sets")
				.withIndex("by_session", (q) => q.eq("sessionId", active._id))
				.collect()
		).sort((a, b) => a.setNumber - b.setNumber || a.loggedAt - b.loggedAt);
		const order = (active.exercises ?? []).map((entry) => entry.exerciseId);
		for (const set of sets)
			if (!order.includes(set.exerciseId)) order.push(set.exerciseId);

		const exercises = [];
		for (const exerciseId of order) {
			const info = await exerciseInfo(ctx, userId, exerciseId);
			const planned =
				active.exercises?.find((entry) => entry.exerciseId === exerciseId)
					?.plannedSets ?? [];
			const logged = sets.filter((set) => set.exerciseId === exerciseId);
			const last = await lastTime(ctx, userId, exerciseId, active._id);
			const unit: LoadUnit =
				planned[0]?.unit ??
				[...logged].sort((a, b) => b.loggedAt - a.loggedAt)[0]?.unit ??
				last[0]?.unit ??
				"kg";
			exercises.push({
				exerciseId,
				name: info.name,
				unit,
				// As the phone (`loadStep`): lbs always step by 5 lb.
				step:
					unit === "lbs"
						? LB_STEP
						: getWeightStep(info.equipment, info.weightIncrement),
				bodyweight: info.equipment === "bodyweight",
				measure: info.measure,
				planned: planned.map((set) => ({
					weight: inUnit(set.weight, set.unit, unit),
					reps: set.reps,
				})),
				logged: logged.map((set) => ({
					setId: set._id,
					setNumber: set.setNumber,
					weight: inUnit(set.weight, set.unit, unit),
					reps: set.reps,
					setType: set.setType,
					plannedReps: set.plannedReps,
					loggedAt: set.loggedAt,
				})),
				lastTime: last.map((set) => ({
					weight: inUnit(set.weight, set.unit, unit),
					reps: set.reps,
				})),
			});
		}
		return {
			ok: true as const,
			data: {
				version: 1,
				session: {
					id: active._id,
					name: active.name ?? null,
					startedAt: active.startTime,
					routineId: active.routineId ?? null,
					exercises,
				},
			},
		};
	},
});

/** The working Sets of the last other session that logged this exercise. */
async function lastTime(
	ctx: QueryCtx,
	userId: string,
	exerciseId: string,
	excludeSessionId: Doc<"workoutSessions">["_id"],
) {
	const history = ctx.db
		.query("sets")
		.withIndex("by_user_exercise_logged_at", (q) =>
			q.eq("userId", userId).eq("exerciseId", exerciseId),
		)
		.order("desc");
	let latest: Doc<"sets"> | null = null;
	let scanned = 0;
	for await (const set of history) {
		if (++scanned > 200) break;
		if (set.sessionId !== excludeSessionId && set.setType !== "warmup") {
			latest = set;
			break;
		}
	}
	if (!latest) return [];
	const { sessionId } = latest;
	return (
		await ctx.db
			.query("sets")
			.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
			.collect()
	)
		.filter((set) => set.exerciseId === exerciseId && set.setType !== "warmup")
		.sort((a, b) => a.setNumber - b.setNumber || a.loggedAt - b.loggedAt);
}

// -- routines -----------------------------------------------------------------

export const routines = internalQuery({
	args: readArgs,
	handler: async (ctx, { keyHash }) => {
		const device = await resolveWatch(ctx, keyHash);
		if (!device) return refused;
		const { userId } = device;
		const recentSets = await ctx.db
			.query("sets")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.order("desc")
			.take(300);
		// Newest by when it was done, not when it reached the server.
		recentSets.sort((a, b) => b.loggedAt - a.loggedAt);
		const recentIds: string[] = [];
		for (const set of recentSets) {
			if (recentIds.length >= RECENT_EXERCISES) break;
			if (!recentIds.includes(set.exerciseId)) recentIds.push(set.exerciseId);
		}
		const recentExercises = [];
		for (const id of recentIds) {
			const exercise = await resolveExercise(ctx, id, userId);
			if (exercise) recentExercises.push({ id, name: exercise.name });
		}
		return {
			ok: true as const,
			data: {
				version: 1,
				routines: await routinesWithLastDone(ctx, userId),
				recentExercises,
			},
		};
	},
});
