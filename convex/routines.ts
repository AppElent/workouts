import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { requireOwned, requireUserId } from "./lib/auth";
import { routineDocument } from "./lib/documents";
import { appError } from "./lib/errors";
import { requireExercise, resolveExercise } from "./lib/exerciseCatalog";
import { withCreateReceipt } from "./lib/operationReceipt";
import { pruneRotation } from "./lib/rotation";
import {
	type Prescription,
	startSession as startStrengthSession,
	validatePrescriptions,
} from "./lib/strengthSession";
import { exerciseReference } from "./lib/validators";

export const MAX_ROUTINE_NAME_LENGTH = 200;

/**
 * Bounds on a Routine at save time so `startSession` stays well under Convex's
 * 8,192 array-element and 1 MiB document limits when expanding `exercises`
 * into `plannedSets` and snapshotting per-exercise strength references.
 */
export const MAX_ROUTINE_EXERCISES = 50;
export const MAX_ROUTINE_TOTAL_SETS = 500;

const routineExercise = v.object({
	exerciseId: exerciseReference,
	defaultSets: v.number(),
	defaultReps: v.number(),
	defaultWeight: v.optional(v.number()),
});

type RoutineExercise = typeof routineExercise.type;

function prescription(exercise: RoutineExercise): Prescription {
	return {
		exerciseId: exercise.exerciseId,
		sets: exercise.defaultSets,
		reps: exercise.defaultReps,
		weight: exercise.defaultWeight ?? 0,
		unit: "kg",
	};
}

async function checkedRoutine(
	ctx: MutationCtx,
	userId: string,
	input: { name: string; exercises: RoutineExercise[] },
) {
	const name = input.name.trim();
	if (!name) throw appError("required", "name");
	if (name.length > MAX_ROUTINE_NAME_LENGTH)
		throw appError("routineNameTooLong", "name");
	if (input.exercises.length === 0) throw appError("required", "exercises");
	if (input.exercises.length > MAX_ROUTINE_EXERCISES)
		throw appError("routineTooLarge", "exercises");
	const prescriptions = input.exercises.map(prescription);
	validatePrescriptions(prescriptions, {
		setsRequired: true,
		checkTotal: false,
	});
	const totalSets = prescriptions.reduce((total, { sets }) => total + sets, 0);
	if (totalSets > MAX_ROUTINE_TOTAL_SETS)
		throw appError("routineTooLarge", "exercises");
	const exercises = await Promise.all(
		input.exercises.map(async (exercise) => ({
			...exercise,
			exerciseId: await requireExercise(ctx, exercise.exerciseId, userId),
		})),
	);
	const seen = new Set<string>();
	for (const exercise of exercises) {
		if (seen.has(exercise.exerciseId))
			throw appError("routineDuplicateExercise", "exercises");
		seen.add(exercise.exerciseId);
	}
	return { name, exercises };
}

/**
 * Next-load suggestions are on unless switched off; only `false` is stored, so
 * switching them back on removes the field (APP-1223).
 */
function suggestionsField(on: boolean) {
	return { loadSuggestions: on ? undefined : false };
}

export const list = query({
	args: {},
	returns: v.array(
		routineDocument.extend({
			exercises: v.array(
				routineDocument.fields.exercises.element.extend({
					exerciseName: v.string(),
				}),
			),
		}),
	),
	handler: async (ctx) => {
		const userId = await requireUserId(ctx);
		const routines = await ctx.db
			.query("routines")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.order("desc")
			.collect();
		return Promise.all(
			routines.map(async (routine) => ({
				...routine,
				exercises: await Promise.all(
					routine.exercises.map(async (exercise) => ({
						...exercise,
						exerciseName:
							(await resolveExercise(ctx, exercise.exerciseId, userId))?.name ??
							"Unknown",
					})),
				),
			})),
		);
	},
});

export const create = mutation({
	args: {
		operationId: v.optional(v.string()),
		name: v.string(),
		exercises: v.array(routineExercise),
		/** Absent leaves suggestions on; see `suggestionsField`. */
		loadSuggestions: v.optional(v.boolean()),
	},
	returns: v.id("routines"),
	handler: async (ctx, { operationId, name, exercises, loadSuggestions }) => {
		const userId = await requireUserId(ctx);
		return withCreateReceipt(
			ctx,
			userId,
			{
				operationId,
				kind: "routine",
				payload: {
					name,
					exercises,
					...(loadSuggestions === undefined ? {} : { loadSuggestions }),
				},
			},
			async () => {
				const routine = await checkedRoutine(ctx, userId, { name, exercises });
				return ctx.db.insert("routines", {
					userId,
					...routine,
					...(loadSuggestions === false ? { loadSuggestions } : {}),
				});
			},
		);
	},
});

export const remove = mutation({
	args: { id: v.id("routines") },
	returns: v.null(),
	handler: async (ctx, { id }) => {
		const userId = await requireUserId(ctx);
		await requireOwned(ctx, userId, id);
		await ctx.db.delete(id);
		await pruneRotation(ctx, userId, id);
	},
});

export const update = mutation({
	args: {
		id: v.id("routines"),
		name: v.string(),
		exercises: v.array(routineExercise),
		/** Absent leaves the stored switch as it is, so older clients never reset it. */
		loadSuggestions: v.optional(v.boolean()),
	},
	returns: v.null(),
	handler: async (ctx, { id, name, exercises, loadSuggestions }) => {
		const userId = await requireUserId(ctx);
		await requireOwned(ctx, userId, id);
		const routine = await checkedRoutine(ctx, userId, { name, exercises });
		await ctx.db.patch(id, {
			...routine,
			...(loadSuggestions === undefined
				? {}
				: suggestionsField(loadSuggestions)),
		});
		return null;
	},
});

export const startSession = mutation({
	args: {
		routineId: v.id("routines"),
		/** For a session logged afterwards; defaults to now. */
		startTime: v.optional(v.number()),
	},
	returns: v.id("workoutSessions"),
	handler: async (ctx, { routineId, startTime }) =>
		startRoutineSession(ctx, await requireUserId(ctx), routineId, startTime),
});

/** Starts a session from a routine; shared by the apps and a paired watch. */
export async function startRoutineSession(
	ctx: MutationCtx,
	userId: string,
	routineId: Id<"routines">,
	startTime?: number,
) {
	const routine = await requireOwned(ctx, userId, routineId);
	const prescriptions: Prescription[] = [];
	for (const exercise of routine.exercises)
		prescriptions.push({
			...prescription(exercise),
			exerciseId: await requireExercise(ctx, exercise.exerciseId, userId),
		});
	return startStrengthSession(ctx, userId, {
		name: routine.name,
		startTime,
		routineId,
		prescriptions,
	});
}
