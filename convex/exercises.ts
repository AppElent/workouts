import { isTimedExercise, validateExerciseInput } from "@foundry/core";
import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { getOptionalUserId, requireOwned, requireUserId } from "./lib/auth";
import { setDocument } from "./lib/documents";
import { appError, checked } from "./lib/errors";
import {
	exerciseDocument,
	exerciseOneRepMaxes,
	exerciseSets,
	resolveExercise,
} from "./lib/exerciseCatalog";
import { rebuildSetReferences } from "./lib/strengthReferences";
import { exerciseReference } from "./lib/validators";

export const listPersonal = query({
	args: { paginationOpts: paginationOptsValidator },
	returns: paginationResultValidator(exerciseDocument),
	handler: async (ctx, { paginationOpts }) => {
		const userId = await getOptionalUserId(ctx);
		if (!userId) return { page: [], isDone: true, continueCursor: "" };
		return ctx.db
			.query("exercises")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.paginate(paginationOpts);
	},
});

export const getById = query({
	args: { id: exerciseReference },
	returns: v.union(
		v.null(),
		v.object({ ...exerciseDocument.fields, _id: exerciseReference }),
	),
	handler: async (ctx, { id }) => {
		return resolveExercise(ctx, id, await getOptionalUserId(ctx));
	},
});

export const getHistory = query({
	args: { exerciseId: exerciseReference },
	returns: v.array(
		setDocument.extend({
			sessionDate: v.number(),
			sessionName: v.union(v.string(), v.null()),
			/** Absent when the session is gone. Trends count only completed ones (APP-2068). */
			sessionStatus: v.optional(
				v.union(
					v.literal("active"),
					v.literal("completed"),
					v.literal("cancelled"),
				),
			),
		}),
	),
	handler: async (ctx, { exerciseId }) => {
		const userId = await requireUserId(ctx);
		const userSets = await exerciseSets(ctx, userId, exerciseId);
		const result = [];
		for (const set of userSets) {
			const session = await ctx.db.get(set.sessionId);
			result.push({
				...set,
				sessionDate: session?.date ?? set.loggedAt,
				sessionName: session?.name ?? null,
				...(session ? { sessionStatus: session.status } : {}),
			});
		}
		return result.sort((a, b) => a.loggedAt - b.loggedAt);
	},
});

const exerciseInput = {
	name: exerciseDocument.fields.name,
	muscleGroups: exerciseDocument.fields.muscleGroups,
	category: exerciseDocument.fields.category,
	equipment: exerciseDocument.fields.equipment,
	notes: exerciseDocument.fields.notes,
	weightIncrement: exerciseDocument.fields.weightIncrement,
	measure: exerciseDocument.fields.measure,
};

/** A personal exercise the caller owns; shipped ones are `readOnly`. */
async function requirePersonalExercise(
	ctx: MutationCtx,
	userId: string,
	id: string,
) {
	const documentId = ctx.db.normalizeId("exercises", id);
	if (!documentId) throw appError("readOnly");
	return requireOwned(ctx, userId, documentId);
}

const createInput = {
	...exerciseInput,
	instructions: exerciseDocument.fields.instructions,
};

export const create = mutation({
	args: createInput,
	returns: v.id("exercises"),
	handler: async (ctx, args) => {
		const userId = await requireUserId(ctx);
		const exercise = checked(validateExerciseInput(args));
		return ctx.db.insert("exercises", {
			...exercise,
			isDefault: false,
			userId,
		});
	},
});

const sameName = (a: string, b: string) =>
	a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/**
 * `create` for connected apps: the caller's Personal Exercise with this name
 * (ignoring case) is returned instead of a duplicate, so a retry is safe.
 */
export const ensurePersonal = mutation({
	args: createInput,
	returns: v.object({ id: v.id("exercises"), created: v.boolean() }),
	handler: async (ctx, args) => {
		const userId = await requireUserId(ctx);
		const exercise = checked(validateExerciseInput(args));
		const existing = await ctx.db
			.query("exercises")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.collect();
		const match = existing.find((row) => sameName(row.name, exercise.name));
		if (match) return { id: match._id, created: false };
		const id = await ctx.db.insert("exercises", {
			...exercise,
			isDefault: false,
			userId,
		});
		return { id, created: true };
	},
});

export const update = mutation({
	args: { id: exerciseReference, ...exerciseInput },
	returns: v.null(),
	handler: async (ctx, { id, ...args }) => {
		const userId = await requireUserId(ctx);
		const exercise = checked(validateExerciseInput(args));
		const before = await requirePersonalExercise(ctx, userId, id);
		// Patch in place: sets, records, routines and instructions keep their identity.
		// An explicit undefined clears notes and weight increment; a client that
		// leaves `measure` out keeps the stored one.
		await ctx.db.patch(before._id, exercise);
		if (isTimedExercise({ ...before, ...exercise }) !== isTimedExercise(before))
			await rebuildSetReferences(ctx, userId, before._id);
		return null;
	},
});

export const remove = mutation({
	args: { id: exerciseReference },
	returns: v.null(),
	handler: async (ctx, { id }) => {
		const userId = await requireUserId(ctx);
		const { _id: documentId } = await requirePersonalExercise(ctx, userId, id);
		const rows = [
			...(await exerciseSets(ctx, userId, id)),
			...(await exerciseOneRepMaxes(ctx, userId, id)),
		];
		for (const row of rows) await ctx.db.delete(row._id);
		await ctx.db.delete(documentId);
	},
});
