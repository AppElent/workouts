import { isTimedExercise, pastRecord, workingVolume } from "@foundry/core";
import { getShippedExercise } from "@foundry/core/exercises";
import { getDocumentSize, type Infer, type Value, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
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
 * What a list keeps back from Convex's 16 MiB read limit while it reads
 * Strength Session documents (APP-2283), for WOD results and work: a session
 * from before the plan caps can be up to 1 MiB, so a page of them could pass
 * the limit on its own.
 */
const SESSION_READ_RESERVE = 2 * MiB;
/** The most a paginated list reads in session documents (APP-2283). */
export const SESSION_READ_BYTES = 16 * MiB - SESSION_READ_RESERVE;
/** The share used when the backend cannot report its usage. */
const SESSION_READ_FALLBACK = 8 * MiB;

/**
 * What routine names may read when the backend cannot report its usage
 * (APP-2323). Without it no work is read, so the session-read reserve is free
 * for names, less the margin for the result. A name is read only while a
 * whole {@link MAX_DOCUMENT_BYTES} routine still fits, so names never read
 * more than this; one lookup and document per row of a 50-row page.
 */
const ROUTINE_NAME_FALLBACK = {
	bytes: SESSION_READ_RESERVE - MARGIN.bytes,
	lookups: 50,
	documents: 50,
};

/** Bytes this query may still read in session documents. */
async function sessionBytesLeft(ctx: QueryCtx, used: number) {
	try {
		const { bytesRead } = await ctx.meta.getTransactionMetrics();
		const left = bytesRead.remaining - SESSION_READ_RESERVE;
		if (Number.isFinite(left)) return left;
	} catch {
		// Fall back to a fixed share.
	}
	return SESSION_READ_FALLBACK - used;
}

/** Where a newest-first list of finished sessions continues: after this one. */
export type SessionKey = { at: number; creationTime: number };

/** Up to `limit` finished sessions newest first, after `key`, in [from, to). */
async function takeFinished(
	ctx: QueryCtx,
	userId: string,
	key: SessionKey | null,
	from: number | undefined,
	to: number | undefined,
	limit: number,
) {
	const same = key
		? await ctx.db
				.query("workoutSessions")
				.withIndex("by_user_status_date", (q) =>
					q
						.eq("userId", userId)
						.eq("status", "completed")
						.eq("date", key.at)
						.lt("_creationTime", key.creationTime),
				)
				.order("desc")
				.take(limit)
		: [];
	if (same.length === limit) return same;
	const older = await ctx.db
		.query("workoutSessions")
		.withIndex("by_user_status_date", (q) => {
			const base = q.eq("userId", userId).eq("status", "completed");
			const upper = key ? key.at : to;
			if (from !== undefined && upper !== undefined)
				return base.gte("date", from).lt("date", upper);
			if (from !== undefined) return base.gte("date", from);
			if (upper !== undefined) return base.lt("date", upper);
			return base;
		})
		.order("desc")
		.take(limit - same.length);
	return [...same, ...older];
}

/**
 * Finished Strength Sessions newest first, after `key` and in [from, to), up
 * to `limit` of them, leaving {@link SESSION_READ_RESERVE} of the query's
 * read limit (APP-2283). It reads in batches no larger than the worst case
 * still fits, so it may return fewer than `limit` while more exist. `exhausted` says none is left; a full
 * page leaves it false.
 */
export async function readFinishedSessions(
	ctx: QueryCtx,
	userId: string,
	{
		key = null,
		from,
		to,
		limit,
	}: {
		key?: SessionKey | null;
		from?: number;
		to?: number;
		limit: number;
	},
): Promise<{ sessions: Doc<"workoutSessions">[]; exhausted: boolean }> {
	const sessions: Doc<"workoutSessions">[] = [];
	let bytes = 0;
	let after = key;
	while (sessions.length < limit) {
		const batch = Math.min(
			limit - sessions.length,
			Math.floor((await sessionBytesLeft(ctx, bytes)) / MAX_DOCUMENT_BYTES),
		);
		if (batch < 1) return { sessions, exhausted: false };
		const rows = await takeFinished(ctx, userId, after, from, to, batch);
		for (const row of rows) bytes += getDocumentSize(row);
		sessions.push(...rows);
		const last = rows[rows.length - 1];
		if (rows.length < batch || !last) return { sessions, exhausted: true };
		after = { at: last.date, creationTime: last._creationTime };
	}
	return { sessions, exhausted: false };
}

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
 * Whether each Strength Session has a WOD result (`undefined` for rows
 * without a session), read against `budget` in page order before any work
 * (APP-2283): a result's notes can make it large, so once a read no longer
 * fits, that row and every later one come without the answer (`undefined`),
 * never a wrong "no". Work then starts from what is left. Results on a
 * session are always its owner's: both writers require the session to be
 * theirs.
 */
export async function hasWodResults(
	ctx: QueryCtx,
	userId: string,
	sessions: readonly (Doc<"workoutSessions"> | undefined)[],
	budget: WorkBudget,
): Promise<(boolean | undefined)[]> {
	const exhausted = budget.exhausted;
	const answers: (boolean | undefined)[] = [];
	for (const session of sessions) {
		if (!session || !reserve(budget, 1, MAX_DOCUMENT_BYTES)) {
			answers.push(undefined);
			continue;
		}
		const results = await ctx.db
			.query("wodResults")
			.withIndex("by_session", (q) => q.eq("sessionId", session._id))
			.take(1);
		spend(budget, results);
		answers.push(results[0]?.userId === userId);
	}
	// Work keeps its own page-order cut: it fits or not on what is left.
	budget.exhausted = exhausted;
	return answers;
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
 * {@link WorkBudget}. When the backend cannot report its usage, the routines
 * read within {@link ROUTINE_NAME_FALLBACK} and no work is read.
 */
export async function sessionSummaries(
	ctx: QueryCtx,
	userId: string,
	sessions: readonly Doc<"workoutSessions">[],
): Promise<{
	summaries: Infer<typeof sessionSummaryValidator>[];
	/** False when a routine name did not fit the read budget (APP-2283). */
	complete: boolean;
}> {
	const budget = await workBudget(ctx);
	const wasExhausted = budget.exhausted;
	// Without the backend's usage, names get a fixed share of their own and
	// work still gets none (APP-2323).
	const nameBudget: WorkBudget = wasExhausted
		? { ...budget, ...ROUTINE_NAME_FALLBACK, exhausted: false }
		: budget;
	const routineNames = new Map<Id<"routines">, string | undefined>();
	let complete = true;
	for (const session of sessions) {
		const id = session.routineId;
		if (session.name !== undefined || !id || routineNames.has(id)) continue;
		if (!reserve(nameBudget, 1, MAX_DOCUMENT_BYTES)) {
			complete = false;
			continue;
		}
		const routine = await ctx.db.get(id);
		if (routine) spend(nameBudget, [routine]);
		routineNames.set(id, routine?.userId === userId ? routine.name : undefined);
	}
	// Names first; work uses what is left.
	budget.exhausted = wasExhausted;
	const names = sessions.map((session) =>
		session.name !== undefined
			? session.name
			: session.routineId
				? routineNames.get(session.routineId)
				: undefined,
	);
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
	return { summaries, complete };
}
