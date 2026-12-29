import {
	getWeightStep,
	type LoadUnit,
	percentOfOneRepMaxLoad,
	SET_LIMITS,
	sessionOneRepMax,
	validatePlannedExercise,
	validateRecordedTime,
} from "@foundry/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireOwned } from "./auth";
import { appError, checked } from "./errors";
import { requireExercise, resolveExercise } from "./exerciseCatalog";
import { advanceRotation } from "./rotation";
import { snapshotStrengthReferences } from "./strengthReferences";

/**
 * One exercise a session starts with, by its canonical id; `sets: 0` adds it
 * without targets.
 */
export type Prescription = {
	exerciseId: string;
	sets: number;
	reps: number;
	weight: number;
	unit: LoadUnit;
};

type SessionPrescription =
	| Prescription
	| {
			exerciseId: string;
			targets: { reps: number; weight: number; unit: LoadUnit }[];
	  };
export function validatePrescriptions(
	prescriptions: readonly SessionPrescription[],
	{
		setsRequired = false,
		// Routines check the same total with their own error.
		checkTotal = true,
	} = {},
) {
	if (prescriptions.length > SET_LIMITS.exercisesPerPrescription.max)
		throw appError(checkTotal ? "sessionTooLarge" : "tooLarge", "exercises");
	const plannedSets = prescriptions.reduce(
		(total, item) =>
			total + ("targets" in item ? item.targets.length : item.sets),
		0,
	);
	if (checkTotal && plannedSets > MAX_SESSION_PLANNED_SETS)
		throw appError("sessionTooLarge", "plannedSets");
	for (const item of prescriptions) {
		if ("targets" in item) {
			if (item.targets.length > SET_LIMITS.plannedSets.max)
				throw appError("tooLarge", "plannedSets");
			for (const target of item.targets)
				checked(
					validatePlannedExercise({
						plannedReps: target.reps,
						plannedWeight: target.weight,
					}),
				);
			continue;
		}
		const { sets, reps, weight } = item;
		checked(
			validatePlannedExercise({
				...(sets === 0 && !setsRequired ? {} : { plannedSets: sets }),
				plannedReps: reps,
				plannedWeight: weight,
			}),
		);
	}
}

type SessionExercises = NonNullable<Doc<"workoutSessions">["exercises"]>;

/** Most exercises one Strength Session holds (APP-2283). */
export const MAX_SESSION_EXERCISES = SET_LIMITS.exercisesPerPrescription.max;
/**
 * Most Planned Sets across one Strength Session (APP-2283), as many as a
 * routine holds. With {@link MAX_SESSION_EXERCISES} it keeps a session
 * document small enough that a 50-row history page stays far inside a
 * query's read limits.
 */
export const MAX_SESSION_PLANNED_SETS = 500;

const plannedSetCount = (exercises: SessionExercises) =>
	exercises.reduce((total, entry) => total + entry.plannedSets.length, 0);

/**
 * Refuses a write that grows a session's plan past its caps. A session
 * already past them from before the caps can still be written as long as
 * the write does not grow it.
 */
function checkSessionPlan(before: SessionExercises, after: SessionExercises) {
	if (after.length > MAX_SESSION_EXERCISES && after.length > before.length)
		throw appError("sessionTooLarge", "exercises");
	const sets = plannedSetCount(after);
	if (sets > MAX_SESSION_PLANNED_SETS && sets > plannedSetCount(before))
		throw appError("sessionTooLarge", "plannedSets");
}

/** Writes a session's exercises within {@link checkSessionPlan}'s caps. */
async function patchSessionExercises(
	ctx: MutationCtx,
	session: Doc<"workoutSessions">,
	exercises: SessionExercises,
) {
	checkSessionPlan(session.exercises ?? [], exercises);
	await ctx.db.patch(session._id, { exercises });
}

export async function getActiveSession(
	ctx: QueryCtx | MutationCtx,
	userId: string,
) {
	return ctx.db
		.query("workoutSessions")
		.withIndex("by_user_status", (q) =>
			q.eq("userId", userId).eq("status", "active"),
		)
		.first();
}

/**
 * Starts the user's one active session, with every prescribed exercise's
 * One-rep Max references snapshotted at the start. The caller has resolved
 * the exercise ids: a hosted workout may name the host's personal exercise.
 * A past `startTime` that matches a session already logged returns that
 * session, active or finished, so a connected app's retry is safe.
 */
export async function startSession(
	ctx: MutationCtx,
	userId: string,
	session: {
		name?: string;
		date?: number;
		/** When it started, for a session logged afterwards; defaults to now. */
		startTime?: number;
		/**
		 * When it ended, for a session recorded only after the fact (a claimed
		 * guest score): it is stored as completed, so an unrelated active
		 * session does not block it.
		 */
		endTime?: number;
		routineId?: Id<"routines">;
		prescriptions: readonly SessionPrescription[];
	},
) {
	const now = Date.now();
	const startTime =
		session.startTime === undefined
			? now
			: checked(validateRecordedTime("startTime", session.startTime, now));
	if (session.startTime !== undefined) {
		// The same past start again is a retry of the first, even once it finished.
		const sameStart = await ctx.db
			.query("workoutSessions")
			.withIndex("by_user_date", (q) =>
				q.eq("userId", userId).eq("date", session.date ?? startTime),
			)
			.take(10);
		const logged = sameStart.find(
			(row) => row.startTime === startTime && row.status !== "cancelled",
		);
		if (logged) return logged._id;
	}
	if (session.endTime === undefined && (await getActiveSession(ctx, userId)))
		throw appError("activeSessionExists");
	validatePrescriptions(session.prescriptions);
	const exercises: NonNullable<Doc<"workoutSessions">["exercises"]> = [];
	for (const prescription of session.prescriptions) {
		const { exerciseId } = prescription;
		let entry = exercises.find((item) => item.exerciseId === exerciseId);
		if (!entry) {
			entry = {
				exerciseId,
				references: await snapshotStrengthReferences(ctx, userId, exerciseId),
				plannedSets: [],
			};
			exercises.push(entry);
		}
		if ("targets" in prescription) {
			for (const target of prescription.targets) {
				entry.plannedSets.push({ ...target, percentOfOneRepMax: null });
			}
			continue;
		}
		const { reps, weight, unit } = prescription;
		for (let set = 0; set < prescription.sets; set++)
			entry.plannedSets.push({
				reps,
				weight,
				unit,
				percentOfOneRepMax: null,
			});
	}
	checkSessionPlan([], exercises);
	return ctx.db.insert("workoutSessions", {
		userId,
		date: session.date ?? startTime,
		startTime,
		name: session.name,
		routineId: session.routineId,
		exercises,
		...(session.endTime === undefined
			? { status: "active" as const }
			: { status: "completed" as const, endTime: session.endTime }),
	});
}

/** The prescriptions of a hosted workout's strength blocks that name an exercise. */
export function hostedPrescriptions(
	blocks: Doc<"hostedWorkouts">["template"]["strengthBlocks"],
): Prescription[] {
	return blocks.flatMap((block) =>
		block.exerciseId
			? [
					{
						exerciseId: block.exerciseId,
						sets: block.defaultSets ?? 0,
						reps: block.defaultReps ?? 0,
						weight: block.defaultWeight ?? 0,
						unit: block.unit ?? "kg",
					},
				]
			: [],
	);
}

export async function requireActiveSession(
	ctx: MutationCtx,
	userId: string,
	sessionId: Id<"workoutSessions">,
) {
	const session = await requireOwned(ctx, userId, sessionId);
	if (session.status !== "active") throw appError("sessionEnded");
	return session;
}

/** Adds an exercise to an active session, snapshotting its references once. */
export async function ensureSessionExercise(
	ctx: MutationCtx,
	userId: string,
	sessionId: Id<"workoutSessions">,
	id: string,
) {
	const session = await requireActiveSession(ctx, userId, sessionId);
	const exerciseId = await requireExercise(ctx, id, userId);
	const exercises = session.exercises ?? [];
	const existing = exercises.find(
		(exercise) => exercise.exerciseId === exerciseId,
	);
	if (!existing?.references) {
		const entry = {
			exerciseId,
			plannedSets: existing?.plannedSets ?? [],
			references: await snapshotStrengthReferences(ctx, userId, exerciseId),
		};
		await patchSessionExercises(
			ctx,
			session,
			existing
				? exercises.map((exercise) =>
						exercise === existing ? entry : exercise,
					)
				: [...exercises, entry],
		);
	}
	return exerciseId;
}

/** One target of `planSessionExercise`: a load, or a share of the 1RM. */
export type PlannedTarget = {
	reps: number;
	weight?: number;
	percentOfOneRepMax?: number;
};

/**
 * The references a plan resolves percentages against: the session's own, as
 * the set editor's percentage chips use, so planning again gives the same
 * loads. Only when the session has no 1RM for the exercise, and nothing is
 * logged for it yet, are they snapshotted again, so a 1RM saved after the
 * exercise joined the session still counts.
 */
async function planReferences(
	ctx: MutationCtx,
	userId: string,
	sessionId: Id<"workoutSessions">,
	entry: NonNullable<Doc<"workoutSessions">["exercises"]>[number],
	usesPercent: boolean,
) {
	const current = entry.references;
	if (!usesPercent || (current && sessionOneRepMax(current))) return current;
	const sessionSets = await ctx.db
		.query("sets")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.collect();
	if (sessionSets.some((set) => set.exerciseId === entry.exerciseId))
		return current;
	return snapshotStrengthReferences(ctx, userId, entry.exerciseId);
}

/**
 * Replaces an active session exercise's Planned Sets, adding the exercise when
 * needed. A percentage resolves against the 1RM the session shows for that
 * exercise (see `planReferences`), so repeating a plan gives the same loads.
 */
export async function planSessionExercise(
	ctx: MutationCtx,
	userId: string,
	sessionId: Id<"workoutSessions">,
	id: string,
	unit: LoadUnit,
	targets: readonly PlannedTarget[],
) {
	if (targets.length > SET_LIMITS.plannedSets.max)
		throw appError("tooLarge", "plannedSets");
	const exerciseId = await ensureSessionExercise(ctx, userId, sessionId, id);
	const session = await requireActiveSession(ctx, userId, sessionId);
	const exercises = session.exercises ?? [];
	const entry = exercises.find((item) => item.exerciseId === exerciseId);
	if (!entry) throw appError("notFound", "exerciseId");
	const references = await planReferences(
		ctx,
		userId,
		sessionId,
		entry,
		targets.some((t) => t.percentOfOneRepMax !== undefined),
	);
	const exercise = await resolveExercise(ctx, exerciseId, userId);
	const stepKg = getWeightStep(
		exercise?.equipment ?? "barbell",
		exercise?.weightIncrement,
	);
	const oneRepMax = references ? sessionOneRepMax(references) : null;
	const plannedSets = targets.map(({ reps, weight, percentOfOneRepMax }) => {
		if ((weight === undefined) === (percentOfOneRepMax === undefined))
			throw appError("invalid", "weight");
		let load = weight ?? 0;
		if (percentOfOneRepMax !== undefined) {
			checked(validatePlannedExercise({ percentOfOneRepMax }));
			if (!oneRepMax) throw appError("unavailable", "oneRepMax");
			load = percentOfOneRepMaxLoad(
				oneRepMax.reference,
				percentOfOneRepMax,
				unit,
				stepKg,
			);
		}
		checked(
			validatePlannedExercise({ plannedReps: reps, plannedWeight: load }),
		);
		return {
			reps,
			weight: load,
			unit,
			percentOfOneRepMax: percentOfOneRepMax ?? null,
		};
	});
	await patchSessionExercises(
		ctx,
		session,
		exercises.map((item) =>
			item === entry ? { ...item, references, plannedSets } : item,
		),
	);
	return {
		exerciseId,
		plannedSets,
		oneRepMax: oneRepMax && {
			value: oneRepMax.reference.value,
			unit: oneRepMax.reference.unit,
			kind: oneRepMax.kind,
		},
	};
}

/** How many recent sessions the phone's "Last time" looks through (`pickPrevious`). */
const PREVIOUS_LOOKBACK = 50;

/** One session's working Sets (anything but warm-ups) of an exercise, as Planned Sets, in set order. */
async function workingSetsAsPlan(
	ctx: QueryCtx | MutationCtx,
	sessionId: Id<"workoutSessions">,
	exerciseId: string,
) {
	const sessionSets = await ctx.db
		.query("sets")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.collect();
	return sessionSets
		.filter((set) => set.exerciseId === exerciseId && set.setType !== "warmup")
		.sort((a, b) => a.setNumber - b.setNumber || a.loggedAt - b.loggedAt)
		.slice(0, SET_LIMITS.plannedSets.max)
		.map(({ reps, weight, unit }) => ({
			reps,
			weight,
			unit,
			percentOfOneRepMax: null,
		}));
}

/**
 * The working Sets (anything but warm-ups) of the most recent session that
 * logged one for this exercise, as Planned Sets, in set order. Empty when the
 * exercise has none yet.
 */
export async function lastWorkingSetsAsPlan(
	ctx: QueryCtx | MutationCtx,
	userId: string,
	exerciseId: string,
) {
	const recent = await ctx.db
		.query("sets")
		.withIndex("by_user_exercise_logged_at", (q) =>
			q.eq("userId", userId).eq("exerciseId", exerciseId),
		)
		.order("desc")
		.take(100);
	// Every non-warm-up set is a working set, as the phone counts them.
	const latest = recent.find((set) => set.setType !== "warmup");
	if (!latest) return [];
	return workingSetsAsPlan(ctx, latest.sessionId, exerciseId);
}

/**
 * The plan for a session started for one exercise: the working Sets of the
 * session its "Last time" compares with (the latest completed one with the same
 * name and no Routine among the recent ones, as the phone's `pickPrevious`),
 * so the plan and "Last time" agree (APP-884). Without one, or when it holds
 * no working Set of the exercise, last time's working Sets of the exercise.
 */
async function exerciseSessionPlan(
	ctx: MutationCtx,
	userId: string,
	session: Doc<"workoutSessions">,
	exerciseId: string,
) {
	const recent = await ctx.db
		.query("workoutSessions")
		.withIndex("by_user_date", (q) => q.eq("userId", userId))
		.order("desc")
		.take(PREVIOUS_LOOKBACK);
	const previous = recent.find(
		(other) =>
			other._id !== session._id &&
			other.status === "completed" &&
			!other.routineId &&
			other.name === session.name,
	);
	const matched = previous
		? await workingSetsAsPlan(ctx, previous._id, exerciseId)
		: [];
	return matched.length > 0
		? matched
		: lastWorkingSetsAsPlan(ctx, userId, exerciseId);
}

/**
 * Starts a session for one exercise: named after it unless a name is given,
 * with its references snapshotted and last time's working Sets as its plan
 * (see `exerciseSessionPlan`).
 */
export async function startExerciseSession(
	ctx: MutationCtx,
	userId: string,
	id: string,
	name?: string,
) {
	const exercise = await resolveExercise(ctx, id, userId);
	if (!exercise) throw appError("notFound", "exerciseId");
	const exerciseId = exercise._id;
	const sessionId = await startSession(ctx, userId, {
		name: name ?? exercise.name,
		prescriptions: [{ exerciseId, sets: 0, reps: 0, weight: 0, unit: "kg" }],
	});
	const session = await ctx.db.get(sessionId);
	if (!session) return sessionId;
	const plannedSets = await exerciseSessionPlan(
		ctx,
		userId,
		session,
		exerciseId,
	);
	if (plannedSets.length > 0)
		await patchSessionExercises(
			ctx,
			session,
			(session.exercises ?? []).map((entry) =>
				entry.exerciseId === exerciseId ? { ...entry, plannedSets } : entry,
			),
		);
	return sessionId;
}

/**
 * Adds an exercise to an active session for Train now (APP-884): like
 * `ensureSessionExercise`, and when the session did not hold it yet, planned
 * from last time's working Sets, as a session started for it is.
 */
export async function addExerciseFromLastTime(
	ctx: MutationCtx,
	userId: string,
	sessionId: Id<"workoutSessions">,
	id: string,
) {
	const before = await requireActiveSession(ctx, userId, sessionId);
	const exerciseId = await ensureSessionExercise(ctx, userId, sessionId, id);
	if (before.exercises?.some((entry) => entry.exerciseId === exerciseId))
		return exerciseId;
	const plannedSets = await lastWorkingSetsAsPlan(ctx, userId, exerciseId);
	if (plannedSets.length === 0) return exerciseId;
	const session = await requireActiveSession(ctx, userId, sessionId);
	await patchSessionExercises(
		ctx,
		session,
		(session.exercises ?? []).map((entry) =>
			entry.exerciseId === exerciseId ? { ...entry, plannedSets } : entry,
		),
	);
	return exerciseId;
}

/**
 * Finishes an active session; one already finished is left as it is. Shared
 * by the apps (`workoutSessions.finish`) and a paired watch.
 */
export async function finishSession(
	ctx: MutationCtx,
	userId: string,
	id: Id<"workoutSessions">,
	endTime?: number,
) {
	const session = await requireOwned(ctx, userId, id);
	if (session.status === "completed") return;
	if (session.status !== "active") throw appError("sessionEnded");
	const set = await ctx.db
		.query("sets")
		.withIndex("by_session", (q) => q.eq("sessionId", id))
		.first();
	const wod = await ctx.db
		.query("wodResults")
		.withIndex("by_session", (q) => q.eq("sessionId", id))
		.first();
	if (!set && !wod) throw appError("emptySession");
	const now = Date.now();
	await ctx.db.patch(id, {
		status: "completed",
		endTime:
			endTime === undefined
				? now
				: checked(
						validateRecordedTime("endTime", endTime, now, session.startTime),
					),
	});
	await advanceRotation(ctx, userId, session.routineId);
}
