/**
 * One change from a paired Apple Watch's outbox (APP-1179,
 * `docs/contracts/watch-api.md`), in its own transaction. The key is resolved
 * again here, so a key revoked half way through an outbox writes nothing more.
 * Each change counts once per `key`: `set.log` through `strengthLogReceipts`,
 * the others through `operationReceipts` (`watchChange`).
 */
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { appError } from "./lib/errors";
import { findReceipt, withCreateReceipt } from "./lib/operationReceipt";
import {
	ensureSessionExercise,
	finishSession,
	startSession,
} from "./lib/strengthSession";
import { loadUnit, setType } from "./lib/validators";
import { startRoutineSession } from "./routines";
import { logSet } from "./sets";
import { resolveWatch } from "./watch";

export const watchChangeValidator = v.union(
	v.object({
		kind: v.literal("session.start"),
		routineId: v.optional(v.string()),
	}),
	v.object({
		kind: v.literal("set.log"),
		sessionId: v.string(),
		exerciseId: v.string(),
		weight: v.number(),
		reps: v.number(),
		plannedReps: v.optional(v.number()),
		unit: loadUnit,
		setNumber: v.optional(v.number()),
		setType: v.optional(setType),
		rpe: v.optional(v.number()),
		loggedAt: v.optional(v.number()),
	}),
	v.object({
		kind: v.literal("exercise.add"),
		sessionId: v.string(),
		exerciseId: v.string(),
	}),
	v.object({
		kind: v.literal("session.finish"),
		sessionId: v.string(),
		endTime: v.optional(v.number()),
	}),
);

export const apply = internalMutation({
	args: { keyHash: v.string(), key: v.string(), change: watchChangeValidator },
	returns: v.union(
		v.object({ ok: v.literal(true), id: v.string() }),
		v.object({ ok: v.literal(false), refused: v.literal("not-signed-in") }),
		v.object({ ok: v.literal(false), notFound: v.literal(true) }),
	),
	handler: async (ctx, { keyHash, key, change }) => {
		const device = await resolveWatch(ctx, keyHash);
		if (!device)
			return { ok: false as const, refused: "not-signed-in" as const };
		const { userId } = device;
		const id = await run(ctx, userId, key, change);
		return id === null
			? { ok: false as const, notFound: true as const }
			: { ok: true as const, id };
	},
});

async function run(
	ctx: MutationCtx,
	userId: string,
	key: string,
	change: typeof watchChangeValidator.type,
): Promise<string | null> {
	// A key counts once across both receipt tables: used for a Set, it is
	// no session change, and the other way round.
	const other =
		change.kind === "set.log" ? "operationReceipts" : "strengthLogReceipts";
	if (await findReceipt(ctx, other, userId, key))
		throw appError("operationConflict");
	switch (change.kind) {
		case "session.start": {
			const routineId =
				change.routineId === undefined
					? undefined
					: ctx.db.normalizeId("routines", change.routineId);
			if (routineId === null) return null;
			return withCreateReceipt(
				ctx,
				userId,
				{ operationId: key, kind: "watchChange", payload: change },
				() =>
					routineId
						? startRoutineSession(ctx, userId, routineId)
						: startSession(ctx, userId, { prescriptions: [] }),
			);
		}
		case "set.log": {
			const sessionId = ctx.db.normalizeId("workoutSessions", change.sessionId);
			if (!sessionId) return null;
			// A retry answers the first log, even when more Sets followed since.
			const done = await findReceipt(ctx, "strengthLogReceipts", userId, key);
			if (done && change.setNumber === undefined) {
				// Every field but the Set number, which the first log chose.
				const first = JSON.parse(done.payload) as Record<string, unknown>;
				const sent = { ...change, setType: change.setType ?? "working" };
				const same = (
					[
						"sessionId",
						"exerciseId",
						"weight",
						"reps",
						"plannedReps",
						"unit",
						"setType",
						"rpe",
						"loggedAt",
					] as const
				).every((field) => first[field] === sent[field]);
				if (!same) throw appError("operationConflict");
				return done.setId;
			}
			const { kind: _, ...set } = change;
			return logSet(ctx, userId, {
				...set,
				operationId: key,
				sessionId,
				setType: change.setType ?? "working",
				setNumber:
					change.setNumber ??
					(await nextSetNumber(ctx, sessionId, change.exerciseId)),
			});
		}
		case "exercise.add": {
			const sessionId = ctx.db.normalizeId("workoutSessions", change.sessionId);
			if (!sessionId) return null;
			return withCreateReceipt(
				ctx,
				userId,
				{ operationId: key, kind: "watchChange", payload: change },
				() => ensureSessionExercise(ctx, userId, sessionId, change.exerciseId),
			);
		}
		case "session.finish": {
			const sessionId = ctx.db.normalizeId("workoutSessions", change.sessionId);
			if (!sessionId) return null;
			return withCreateReceipt(
				ctx,
				userId,
				{ operationId: key, kind: "watchChange", payload: change },
				async () => {
					await finishSession(ctx, userId, sessionId, change.endTime);
					return sessionId;
				},
			);
		}
	}
}

/** One past the highest Set number of this exercise in the session. */
async function nextSetNumber(
	ctx: MutationCtx,
	sessionId: Id<"workoutSessions">,
	exerciseId: string,
) {
	const sets = await ctx.db
		.query("sets")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.collect();
	return (
		sets
			.filter((set) => set.exerciseId === exerciseId)
			.reduce((highest, set) => Math.max(highest, set.setNumber), 0) + 1
	);
}
