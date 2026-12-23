import {
	calculateOneRepMax,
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

/**
 * Work volume in kg per ISO week, oldest first. Weeks follow the caller's
 * calendar: `utcOffsetMinutes` is minutes east of UTC. Builds older than
 * #194 omit it and get UTC weeks, as the previous server gave them.
 */
export const weeklyVolume = query({
	args: {
		exerciseId: exerciseReference,
		utcOffsetMinutes: v.optional(v.number()),
	},
	returns: v.array(v.object({ week: v.string(), volume: v.number() })),
	handler: async (ctx, { exerciseId, utcOffsetMinutes = 0 }) => {
		const userId = await requireUserId(ctx);
		checkOffset(utcOffsetMinutes);
		const timed = isTimedExercise(
			await resolveExercise(ctx, exerciseId, userId),
		);
		const weeks = new Map<string, Doc<"sets">[]>();
		for (const set of await exerciseSets(ctx, userId, exerciseId)) {
			const week = isoWeekKey(isoDateAt(set.loggedAt, utcOffsetMinutes));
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
 * only its oldest weeks.
 */
const SESSION_BUDGET = 400;
const SET_BUDGET = 8000;
const RECORD_BUDGET = 1000;
/** Body-metric rows scanned, newest first, for the latest weigh-in. */
const WEIGH_IN_PAGE = 100;
const WEIGH_IN_PAGES = 5;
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
 * local day and `utcOffsetMinutes` its offset, as `weeklyVolume` takes it.
 * Reads completed sessions of the last 12 weeks and their sets, never every
 * set of the account.
 */
export const overview = query({
	args: { today: v.string(), utcOffsetMinutes: v.number() },
	returns: overviewResult,
	handler: async (ctx, { today, utcOffsetMinutes }) => {
		const userId = await requireUserId(ctx);
		checkOffset(utcOffsetMinutes);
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
				sets: number;
				last: number;
				bySession: Map<string, { date: number; valueKg: number }>;
			}
		>();
		let setsRead = 0;
		for (const session of sessions) {
			if (setsRead >= SET_BUDGET) break;
			const sets = await ctx.db
				.query("sets")
				.withIndex("by_session", (q) => q.eq("sessionId", session._id))
				.take(SET_BUDGET - setsRead);
			setsRead += sets.length;
			for (const set of sets) {
				if (set.userId !== userId || set.setType === "warmup") continue;
				const exercise = await exerciseOf(set.exerciseId);
				const week = isoWeekKey(isoDateAt(set.loggedAt, utcOffsetMinutes));
				const group = exercise ? primaryMuscleGroup(exercise) : "other";
				const counts = groupSets.get(group) ?? { sets: 0, before: 0 };
				if (week === thisWeek) counts.sets += 1;
				else if (week >= averageFrom && week < thisWeek) counts.before += 1;
				groupSets.set(group, counts);
				if (!isReferenceEligible(set, exercise)) continue;
				const estimate = calculateOneRepMax(
					toKg(set.weight, set.unit),
					set.reps,
				).value;
				const lift = lifts.get(set.exerciseId) ?? {
					sets: 0,
					last: 0,
					bySession: new Map(),
				};
				lift.sets += 1;
				lift.last = Math.max(lift.last, session.date);
				const best = lift.bySession.get(session._id);
				if (!best || estimate > best.valueKg)
					lift.bySession.set(session._id, {
						date: session.date,
						valueKg: estimate,
					});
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
					b.sets - a.sets || b.last - a.last || idA.localeCompare(idB),
			)
			.slice(0, TOP_LIFTS)
			.map(([exerciseId, lift]) => ({
				exerciseId,
				sets: lift.sets,
				points: [...lift.bySession.values()].sort((a, b) => a.date - b.date),
			}));

		const hasStrength =
			sessions.length > 0 ||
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
			records: await recentRecords(ctx, userId, exerciseOf),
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
) {
	const byExercise = new Map<string, Doc<"oneRepMaxes">[]>();
	for (const record of await ctx.db
		.query("oneRepMaxes")
		.withIndex("by_user", (q) => q.eq("userId", userId))
		.order("desc")
		.take(RECORD_BUDGET)) {
		if (!record.sourceSetId) continue;
		byExercise.set(record.exerciseId, [
			...(byExercise.get(record.exerciseId) ?? []),
			record,
		]);
	}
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
	const points = counted(
		await ctx.db
			.query("bodyMetrics")
			.withIndex("by_user_date", (q) =>
				q.eq("userId", userId).gte("date", from),
			)
			.collect(),
	).sort((a, b) => a.date - b.date);
	let latest = points[points.length - 1] ?? null;
	// Rows without a weight (body fat only) can be newer than the last
	// weigh-in, so page back by date until a counted weight turns up.
	let before = from;
	for (let page = 0; latest === null && page < WEIGH_IN_PAGES; page++) {
		const rows = await ctx.db
			.query("bodyMetrics")
			.withIndex("by_user_date", (q) =>
				q.eq("userId", userId).lt("date", before),
			)
			.order("desc")
			.take(WEIGH_IN_PAGE);
		latest = counted(rows).sort((a, b) => b.date - a.date)[0] ?? null;
		if (rows.length < WEIGH_IN_PAGE) break;
		before = rows[rows.length - 1].date;
	}
	return { points, latest };
}
