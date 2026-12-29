import { isTimedExercise, pastRecord, workingVolume } from "@foundry/core";
import { getShippedExercise } from "@foundry/core/exercises";
import { getDocumentSize, type Infer, type Value, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { resolveExercise } from "./exerciseCatalog";

/** The shape {@link sessionSummaries} returns, for the queries' `returns`. */
export const sessionSummaryValidator = v.object({
	_id: v.id("workoutSessions"),
	date: v.number(),
	name: v.optional(v.string()),
	durationSeconds: v.number(),
	/** Absent when unavailable: see {@link strengthWork}. */
	setCount: v.optional(v.number()),
	/** Absent when unavailable: see {@link strengthWork}. */
	volumeKg: v.optional(v.number()),
});

/**
 * The most Sets a list reads per Strength Session for its work (APP-2053),
 * so a 50-row page reads at most about 10,000 Sets. A session with more stays
 * listed without its work, so a partial total never reads as the whole.
 */
export const WORK_SET_LIMIT = 200;

type ResolvedExercise = Awaited<ReturnType<typeof resolveExercise>>;

const MiB = 1 << 20;
/** Convex's largest document. */
const MAX_DOCUMENT_BYTES = MiB;
/**
 * A generous ceiling on one Set: a 500-character note (`SET_NOTE_LENGTH`) is
 * at most 1,500 UTF-8 bytes, the other fields well under 1 KiB.
 */
const MAX_SET_BYTES = 4 * 1024;
/**
 * What a query keeps back from its remaining limits after strength work, for
 * building its result.
 */
const MARGIN = { bytes: 256 * 1024, lookups: 32, documents: 256 };

/**
 * One query's allowance for strength work, shared by its rows in page order
 * (APP-2053), with the Exercises it resolved. It starts from what the query
 * has left of Convex's read limits, so take it after every other read the
 * query makes. Before each read it reserves the most that read can cost; once
 * a read no longer fits, that row and every later one come without work, so
 * the page itself always loads.
 */
export type WorkBudget = {
	bytes: number;
	lookups: number;
	documents: number;
	exhausted: boolean;
	exercises: Map<string, ResolvedExercise>;
};

export async function workBudget(ctx: QueryCtx): Promise<WorkBudget> {
	const budget = {
		bytes: 0,
		lookups: 0,
		documents: 0,
		// Without the backend's usage, no row gets work: no share is safe.
		exhausted: true,
		exercises: new Map(),
	};
	try {
		const metrics = await ctx.meta.getTransactionMetrics();
		const left = {
			bytes: metrics.bytesRead.remaining - MARGIN.bytes,
			lookups: metrics.databaseQueries.remaining - MARGIN.lookups,
			documents: metrics.documentsRead.remaining - MARGIN.documents,
		};
		if (Object.values(left).every(Number.isFinite))
			return { ...budget, ...left, exhausted: false };
	} catch {
		// Keep the exhausted budget.
	}
	return budget;
}

/** Takes a read of at most `documents` documents and `bytes` bytes, if it fits. */
function reserve(budget: WorkBudget, documents: number, bytes: number) {
	if (
		budget.exhausted ||
		budget.bytes < bytes ||
		budget.documents < documents ||
		budget.lookups < 1
	)
		budget.exhausted = true;
	else budget.lookups--;
	return !budget.exhausted;
}

function spend(budget: WorkBudget, docs: readonly Record<string, Value>[]) {
	budget.documents -= docs.length;
	for (const doc of docs) budget.bytes -= getDocumentSize(doc);
}

/**
 * Whether a Strength Session has a WOD result, read against `budget` like its
 * work (APP-2283): a result's notes can make it large, so once the read no
 * longer fits this row and every later one come without the answer
 * (`undefined`). Results on a session are always its owner's: both writers
 * require the session to be theirs.
 */
export async function hasWodResult(
	ctx: QueryCtx,
	userId: string,
	session: Doc<"workoutSessions">,
	budget: WorkBudget,
): Promise<boolean | undefined> {
	if (!reserve(budget, 1, MAX_DOCUMENT_BYTES)) return undefined;
	const results = await ctx.db
		.query("wodResults")
		.withIndex("by_session", (q) => q.eq("sessionId", session._id))
		.take(1);
	spend(budget, results);
	return results[0]?.userId === userId;
}

export type StrengthWork = {
	setCount?: number;
	volumeKg?: number;
	recordCount?: number;
};

/**
 * A Strength Session's logged work: working Sets, work volume, and how many of
 * its exercises set a new record against the references the session started
 * with (as `/summary` counts them with `pastRecord`). Pass `records: false`
 * to skip the record count. Returns `{}`, no work at all, for a session with
 * more than {@link WORK_SET_LIMIT} Sets or once `budget` runs out. Call it
 * for one row at a time, in page order.
 */
export async function strengthWork(
	ctx: QueryCtx,
	userId: string,
	session: Doc<"workoutSessions">,
	budget: WorkBudget,
	{ records = true }: { records?: boolean } = {},
): Promise<StrengthWork> {
	if (
		!reserve(budget, WORK_SET_LIMIT + 1, (WORK_SET_LIMIT + 1) * MAX_SET_BYTES)
	)
		return {};
	const sets = await ctx.db
		.query("sets")
		.withIndex("by_session", (q) => q.eq("sessionId", session._id))
		.take(WORK_SET_LIMIT + 1);
	spend(budget, sets);
	if (sets.length > WORK_SET_LIMIT) return {};
	const ids = [...new Set(sets.map((set) => set.exerciseId))];
	for (const id of ids) {
		if (budget.exercises.has(id)) continue;
		const shipped = getShippedExercise(id);
		if (shipped) {
			budget.exercises.set(id, shipped);
			continue;
		}
		if (!reserve(budget, 1, MAX_DOCUMENT_BYTES)) return {};
		const exercise = await resolveExercise(ctx, id, userId);
		if (exercise) spend(budget, [exercise]);
		budget.exercises.set(id, exercise);
	}
	const resolved = (id: string) => budget.exercises.get(id);
	const recordCount = records
		? ids.filter((id) =>
				pastRecord(
					sets.filter((set) => set.exerciseId === id),
					resolved(id),
					session.exercises?.find((entry) => entry.exerciseId === id)
						?.references,
				),
			).length
		: 0;
	return {
		setCount: sets.filter((set) => set.setType !== "warmup").length,
		volumeKg: Math.round(
			workingVolume(sets, (id) => isTimedExercise(resolved(id) ?? null)),
		),
		recordCount,
	};
}

/**
 * Finished Strength Sessions as Home and History list them (APP-1227): name
 * (the routine's when unnamed), duration, logged Sets and work volume. Reads
 * the routines first, then each session's work in page order against one
 * {@link WorkBudget}.
 */
export async function sessionSummaries(
	ctx: QueryCtx,
	userId: string,
	sessions: readonly Doc<"workoutSessions">[],
): Promise<Infer<typeof sessionSummaryValidator>[]> {
	const names = await Promise.all(
		sessions.map(async (session) => {
			if (session.name !== undefined) return session.name;
			const routine = session.routineId
				? await ctx.db.get(session.routineId)
				: null;
			return routine?.userId === userId ? routine.name : undefined;
		}),
	);
	const budget = await workBudget(ctx);
	const summaries = [];
	for (const [index, session] of sessions.entries()) {
		const { setCount, volumeKg } = await strengthWork(
			ctx,
			userId,
			session,
			budget,
			{ records: false },
		);
		summaries.push({
			_id: session._id,
			date: session.date,
			name: names[index],
			durationSeconds:
				session.endTime === undefined
					? 0
					: Math.max(
							0,
							Math.round((session.endTime - session.startTime) / 1000),
						),
			setCount,
			volumeKg,
		});
	}
	return summaries;
}
