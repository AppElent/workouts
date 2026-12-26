import {
	countsAsWeight,
	isoDateAt,
	isoWeekKey,
	isRealIsoDate,
	isReferenceEligible,
	isTimedExercise,
	MUSCLE_GROUP_KEYS,
	markUncountedWeights,
	primaryMuscleGroup,
	resolveStrengthReferences,
	sessionEstimates,
	shiftIsoDate,
	toKg,
	weekStartMonday,
	workingVolume,
} from "@foundry/core";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { type QueryCtx, query } from "./_generated/server";
import { requireUserId } from "./lib/auth";
import { appError } from "./lib/errors";
import { exerciseSets, resolveExercise } from "./lib/exerciseCatalog";
import { exerciseReference, loadUnit } from "./lib/validators";

/** UTC offsets run from UTC−12:00 to UTC+14:00. */
const MAX_UTC_OFFSET_MINUTES = 14 * 60;

function checkOffset(utcOffsetMinutes: number) {
	if (
		!Number.isInteger(utcOffsetMinutes) ||
		Math.abs(utcOffsetMinutes) > MAX_UTC_OFFSET_MINUTES
	)
		throw appError("invalid", "utcOffsetMinutes");
}

/** Older builds send only the current offset (or nothing for UTC). */
function setWeekKey(timeZone: string | undefined, utcOffsetMinutes: number) {
	checkOffset(utcOffsetMinutes);
	if (timeZone === undefined)
		return (loggedAt: number) =>
			isoWeekKey(isoDateAt(loggedAt, utcOffsetMinutes));
	if (!timeZone || timeZone.length > 64) throw appError("invalid", "timeZone");
	let calendar: Intl.DateTimeFormat;
	try {
		calendar = new Intl.DateTimeFormat("en-US", {
			timeZone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
		});
	} catch {
		throw appError("invalid", "timeZone");
	}
	return (loggedAt: number) => {
		const parts = calendar.formatToParts(loggedAt);
		const part = (type: string) => parts.find((p) => p.type === type)?.value;
		return isoWeekKey(`${part("year")}-${part("month")}-${part("day")}`);
	};
}

/** Work volume in kg per local ISO week, oldest first. */
export const weeklyVolume = query({
	args: {
		exerciseId: exerciseReference,
		utcOffsetMinutes: v.optional(v.number()),
		timeZone: v.optional(v.string()),
	},
	returns: v.array(v.object({ week: v.string(), volume: v.number() })),
	handler: async (ctx, { exerciseId, timeZone, utcOffsetMinutes = 0 }) => {
		const userId = await requireUserId(ctx);
		const weekOf = setWeekKey(timeZone, utcOffsetMinutes);
		const timed = isTimedExercise(
			await resolveExercise(ctx, exerciseId, userId),
		);
		const weeks = new Map<string, Doc<"sets">[]>();
		for (const set of await exerciseSets(ctx, userId, exerciseId)) {
			const week = weekOf(set.loggedAt);
			const sets = weeks.get(week);
			if (sets) sets.push(set);
			else weeks.set(week, [set]);
		}
		return [...weeks]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([week, sets]) => ({
				week,
				volume: Math.round(workingVolume(sets, () => timed)),
			}));
	},
});

/** Weeks of completed sessions the overview reads: this week and 11 before. */
const OVERVIEW_WEEKS = 12;
/** The complete weeks before this one that the muscle-group average spans. */
const AVERAGE_WEEKS = 4;
const TOP_LIFTS = 5;
/**
 * Read budgets that keep the overview inside Convex's per-query limits: the
 * newest sessions and their sets are read first, so a very large account loses
 * only its oldest weeks. Together they stay under 28,000 of the 32,000 documents
 * a query may read.
 */
const SESSION_BUDGET = 400;
const SET_BUDGET = 16000;
/** Reference rows read for the records, across every exercise. */
const RECORD_BUDGET = 4000;
/** Body-metric rows scanned, newest first, for the day of the latest weigh-in. */
const WEIGH_IN_SCAN = 5000;
/** Body-metric rows the trend reads, newest first, and the most read for one day. */
const WEIGHT_ROWS = 1000;
const RECENT_RECORDS = 3;
/** Days of weigh-ins the body-weight tile draws. */
const WEIGHT_DAYS = 42;

const muscleGroupKey = v.union(
	...MUSCLE_GROUP_KEYS.map((key) => v.literal(key)),
	v.literal("other"),
);

const overviewResult = v.object({
	/** Whether the account has logged any strength set at all. */
	hasStrength: v.boolean(),
	/** Whether the account has logged any Run or Ride. */
	hasEndurance: v.boolean(),
	/** Working sets per primary muscle group: this week, and the average of the four weeks before. */
	muscleGroups: v.array(
		v.object({ group: muscleGroupKey, sets: v.number(), average: v.number() }),
	),
	/** The most-trained loaded lifts of the last 12 weeks, with the best estimated 1RM per session. */
	topLifts: v.array(
		v.object({
			exerciseId: v.string(),
			sets: v.number(),
			points: v.array(v.object({ date: v.number(), valueKg: v.number() })),
		}),
	),
	/** The newest set-derived One-rep Max records, newest first. */
	records: v.array(
		v.object({
			exerciseId: v.string(),
			kind: v.union(v.literal("measured"), v.literal("estimated")),
			valueKg: v.number(),
			weight: v.number(),
			reps: v.number(),
			unit: loadUnit,
			date: v.number(),
		}),
	),
	/** Counted weigh-ins of the last six weeks, oldest first, and the latest one ever. */
	bodyWeight: v.object({
		points: v.array(
			v.object({ date: v.number(), weight: v.number(), unit: loadUnit }),
		),
		latest: v.union(
			v.object({ date: v.number(), weight: v.number(), unit: loadUnit }),
			v.null(),
		),
	}),
});

/** The instant a local calendar day starts, for a caller `offset` minutes east of UTC. */
function dayStart(date: string, offset: number) {
	return Date.parse(`${date}T00:00:00Z`) - offset * 60_000;
}

/**
 * What Progress opens on (APP-1222): this week's working sets per muscle group
 * against the four weeks before, estimated-1RM trends of the most-trained
 * lifts, the newest records and the body-weight trend. `today` is the caller's
 * local day. Only set weeks use the historical offset in `timeZone`.
 * Reads completed sessions of the last 12 weeks and their sets, never every
 * set of the account.
 */
export const overview = query({
	args: {
		today: v.string(),
		timeZone: v.optional(v.string()),
		utcOffsetMinutes: v.number(),
	},
	returns: overviewResult,
	handler: async (ctx, { today, timeZone, utcOffsetMinutes }) => {
		const userId = await requireUserId(ctx);
		const weekOf = setWeekKey(timeZone, utcOffsetMinutes);
		if (!isRealIsoDate(today)) throw appError("invalid", "today");
		const monday = weekStartMonday(today);
		const thisWeek = isoWeekKey(today);
		const from = dayStart(
			shiftIsoDate(monday, -7 * (OVERVIEW_WEEKS - 1)),
			utcOffsetMinutes,
		);
		const averageFrom = isoWeekKey(shiftIsoDate(monday, -7 * AVERAGE_WEEKS));

		const sessions = await ctx.db
			.query("workoutSessions")
			.withIndex("by_user_status_date", (q) =>
				q
					.eq("userId", userId)
					.eq("status", "completed")
					.gte("date", from)
					.lt("date", dayStart(shiftIsoDate(today, 1), utcOffsetMinutes)),
			)
			.order("desc")
			.take(SESSION_BUDGET);
		const exercises = new Map<
			string,
			Awaited<ReturnType<typeof resolveExercise>>
		>();
		const exerciseOf = async (id: string) => {
			if (!exercises.has(id))
				exercises.set(id, await resolveExercise(ctx, id, userId));
			return exercises.get(id) ?? null;
		};

		const groupSets = new Map<string, { sets: number; before: number }>();
		const lifts = new Map<
			string,
			{
				last: number;
				exercise: Awaited<ReturnType<typeof resolveExercise>>;
				sets: (Doc<"sets"> & { sessionDate: number })[];
			}
		>();
		let setsRead = 0;
		const trained = new Set<string>();
		for (const session of sessions) {
			if (setsRead >= SET_BUDGET) break;
			const sets = await ctx.db
				.query("sets")
				.withIndex("by_session", (q) => q.eq("sessionId", session._id))
				.take(SET_BUDGET - setsRead);
			setsRead += sets.length;
			for (const set of sets) {
				if (set.userId !== userId) continue;
				trained.add(set.exerciseId);
				if (set.setType === "warmup") continue;
				const exercise = await exerciseOf(set.exerciseId);
				const week = weekOf(set.loggedAt);
				const group = exercise ? primaryMuscleGroup(exercise) : "other";
				const counts = groupSets.get(group) ?? { sets: 0, before: 0 };
				if (week === thisWeek) counts.sets += 1;
				else if (week >= averageFrom && week < thisWeek) counts.before += 1;
				groupSets.set(group, counts);
				if (!isReferenceEligible(set, exercise)) continue;
				const lift = lifts.get(set.exerciseId) ?? {
					last: 0,
					exercise,
					sets: [],
				};
				lift.last = Math.max(lift.last, session.date);
				lift.sets.push({ ...set, sessionDate: session.date });
				lifts.set(set.exerciseId, lift);
			}
		}

		const muscleGroups = [...MUSCLE_GROUP_KEYS, "other" as const].flatMap(
			(group) => {
				const counts = groupSets.get(group);
				if (!counts || (counts.sets === 0 && counts.before === 0)) return [];
				return [
					{
						group,
						sets: counts.sets,
						average: Math.round((counts.before / AVERAGE_WEEKS) * 10) / 10,
					},
				];
			},
		);
		const topLifts = [...lifts]
			.sort(
				([idA, a], [idB, b]) =>
					b.sets.length - a.sets.length ||
					b.last - a.last ||
					idA.localeCompare(idB),
			)
			.slice(0, TOP_LIFTS)
			.map(([exerciseId, lift]) => ({
				exerciseId,
				sets: lift.sets.length,
				// The same per-session trend as one exercise's chart (APP-2068).
				points: sessionEstimates(lift.sets, lift.exercise),
			}));

		const hasStrength =
			trained.size > 0 ||
			(await ctx.db
				.query("sets")
				.withIndex("by_user", (q) => q.eq("userId", userId))
				.first()) !== null;

		const hasEndurance =
			(await ctx.db
				.query("activities")
				.withIndex("by_user_occurred_at", (q) => q.eq("userId", userId))
				.first()) !== null;

		return {
			hasStrength,
			hasEndurance,
			muscleGroups,
			topLifts,
			records: await recentRecords(ctx, userId, exerciseOf, trained),
			bodyWeight: await bodyWeightTrend(
				ctx,
				userId,
				dayStart(shiftIsoDate(today, -WEIGHT_DAYS), utcOffsetMinutes),
				utcOffsetMinutes,
			),
		};
	},
});

async function recentRecords(
	ctx: QueryCtx,
	userId: string,
	exerciseOf: (id: string) => ReturnType<typeof resolveExercise>,
	trained: ReadonlySet<string>,
) {
	const byExercise = new Map<string, Doc<"oneRepMaxes">[]>();
	const add = (record: Doc<"oneRepMaxes">) => {
		if (!record.sourceSetId) return;
		const rows = byExercise.get(record.exerciseId) ?? [];
		rows.push(record);
		byExercise.set(record.exerciseId, rows);
	};
	// The table has no date index, so a scan by insertion order alone could
	// drop a recent record behind many older rows written later. Read every
	// recently trained exercise (newest first) through its own index, keeping
	// an exercise only when all its rows fit the budget; what is left of the
	// budget fills in exercises not trained in the overview's weeks.
	let reads = 0;
	for (const exerciseId of trained) {
		const rows: Doc<"oneRepMaxes">[] = [];
		let complete = true;
		for await (const record of ctx.db
			.query("oneRepMaxes")
			.withIndex("by_user_exercise", (q) =>
				q.eq("userId", userId).eq("exerciseId", exerciseId),
			)) {
			if (++reads > RECORD_BUDGET) {
				complete = false;
				break;
			}
			rows.push(record);
		}
		if (!complete) break;
		for (const record of rows) add(record);
	}
	if (reads < RECORD_BUDGET)
		for (const record of await ctx.db
			.query("oneRepMaxes")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.order("desc")
			.take(RECORD_BUDGET - reads))
			if (!trained.has(record.exerciseId)) add(record);
	const newest: {
		record: Doc<"oneRepMaxes">;
		kind: "measured" | "estimated";
	}[] = [];
	for (const [exerciseId, records] of byExercise) {
		const exercise = await exerciseOf(exerciseId);
		if (!exercise) continue;
		const { measured, estimated } = resolveStrengthReferences(
			records,
			exercise,
		);
		const latest =
			measured && (!estimated || measured.date >= estimated.date)
				? { record: measured, kind: "measured" as const }
				: estimated
					? { record: estimated, kind: "estimated" as const }
					: null;
		if (latest) newest.push(latest);
	}
	newest.sort((a, b) => b.record.date - a.record.date);
	const records = [];
	for (const { record, kind } of newest) {
		if (records.length === RECENT_RECORDS) break;
		const set = record.sourceSetId
			? await ctx.db.get(record.sourceSetId)
			: null;
		if (!set || set.userId !== userId) continue;
		records.push({
			exerciseId: record.exerciseId,
			kind,
			valueKg: toKg(record.value, record.unit),
			weight: set.weight,
			reps: set.reps,
			unit: set.unit,
			date: record.date,
		});
	}
	return records;
}

async function bodyWeightTrend(
	ctx: QueryCtx,
	userId: string,
	from: number,
	utcOffsetMinutes: number,
) {
	const counted = (rows: Doc<"bodyMetrics">[]) =>
		markUncountedWeights(rows, utcOffsetMinutes).flatMap((row) =>
			countsAsWeight(row)
				? [{ date: row.date, weight: row.weight, unit: row.unit }]
				: [],
		);
	// Newest rows first, capped; when the cap cuts into a day, drop that
	// partial day so the manual-over-Health rule always sees whole days.
	let windowRows = await ctx.db
		.query("bodyMetrics")
		.withIndex("by_user_date", (q) => q.eq("userId", userId).gte("date", from))
		.order("desc")
		.take(WEIGHT_ROWS);
	// Where the search for an older latest weigh-in starts: below the window,
	// or at the end of the day the cap cut into.
	let searchBelow = from;
	if (windowRows.length === WEIGHT_ROWS) {
		const cut = isoDateAt(
			windowRows[windowRows.length - 1].date,
			utcOffsetMinutes,
		);
		windowRows = windowRows.filter(
			(row) => isoDateAt(row.date, utcOffsetMinutes) !== cut,
		);
		searchBelow = dayStart(shiftIsoDate(cut, 1), utcOffsetMinutes);
	}
	const points = counted(windowRows).sort((a, b) => a.date - b.date);
	return {
		points,
		latest:
			points[points.length - 1] ??
			(await latestWeighIn(ctx, userId, searchBelow, utcOffsetMinutes)),
	};
}

/**
 * The newest counted weight before `before`. Rows without a weight (body fat
 * only) can be newer than it, so find the newest row with a weight, then walk
 * its local day newest first: a manual weigh-in that day outranks a Health one,
 * so the newest manual weight wins, else the newest weight.
 */
async function latestWeighIn(
	ctx: QueryCtx,
	userId: string,
	before: number,
	utcOffsetMinutes: number,
) {
	let newest: Doc<"bodyMetrics"> | null = null;
	let scanned = 0;
	for await (const row of ctx.db
		.query("bodyMetrics")
		.withIndex("by_user_date", (q) => q.eq("userId", userId).lt("date", before))
		.order("desc")) {
		if (row.weight !== undefined) {
			newest = row;
			break;
		}
		if (++scanned >= WEIGH_IN_SCAN) return null;
	}
	if (newest === null || newest.source === undefined)
		return newest && pointOf(newest);
	const start = dayStart(
		isoDateAt(newest.date, utcOffsetMinutes),
		utcOffsetMinutes,
	);
	for await (const row of ctx.db
		.query("bodyMetrics")
		.withIndex("by_user_date", (q) =>
			q.eq("userId", userId).gte("date", start).lte("date", newest.date),
		)
		.order("desc")) {
		if (row.weight !== undefined && row.source === undefined)
			return pointOf(row);
		if (++scanned >= WEIGH_IN_SCAN) break;
	}
	return pointOf(newest);
}

function pointOf(row: Doc<"bodyMetrics">) {
	return row.weight === undefined
		? null
		: { date: row.date, weight: row.weight, unit: row.unit };
}
