import {
	isoDateAt,
	isoWeekKey,
	isRealIsoDate,
	isReferenceEligible,
	isTimedExercise,
	MUSCLE_GROUP_KEYS,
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
import { countedWeights } from "./bodyMetrics";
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

/** Work volume in kg from completed sessions per local ISO week, oldest first. */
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
		// Completed sessions only, as the 1RM trend and the overview count them
		// (APP-2072): an active, cancelled or deleted session adds no volume.
		const completed = new Map<string, boolean>();
		for (const set of await exerciseSets(ctx, userId, exerciseId)) {
			let counts = completed.get(set.sessionId);
			if (counts === undefined) {
				const session = await ctx.db.get(set.sessionId);
				counts = session?.status === "completed";
				completed.set(set.sessionId, counts);
			}
			if (!counts) continue;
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
// Keep the newest sessions when either the row caps or transaction limits bind.
// Reserve room for the next document, its exercise, and the two presence reads.
async function roomForTraining(ctx: QueryCtx) {
	const { bytesRead, documentsRead, databaseQueries } =
		await ctx.meta.getTransactionMetrics();
	return (
		bytesRead.remaining > 5 * 1024 * 1024 &&
		documentsRead.remaining > 5 &&
		databaseQueries.remaining > 5
	);
}
const SESSION_BUDGET = 400;
const SET_BUDGET = 16000;
// Four indexed bests per exercise (two sources × two units), plus discovery.
const RECORD_EXERCISES = 500;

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

		const exercises = new Map<
			string,
			Awaited<ReturnType<typeof resolveExercise>>
		>();
		const exerciseOf = async (id: string) => {
			if (!exercises.has(id))
				exercises.set(id, await resolveExercise(ctx, id, userId));
			return exercises.get(id) ?? null;
		};

		const bodyWeight = await bodyWeightTrend(
			ctx,
			userId,
			dayStart(shiftIsoDate(today, -WEIGHT_DAYS), utcOffsetMinutes),
			utcOffsetMinutes,
		);
		const records = await recentRecords(ctx, userId, exerciseOf);
		const sessions = ctx.db
			.query("workoutSessions")
			.withIndex("by_user_status_date", (q) =>
				q
					.eq("userId", userId)
					.eq("status", "completed")
					.gte("date", from)
					.lt("date", dayStart(shiftIsoDate(today, 1), utcOffsetMinutes)),
			)
			.order("desc");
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
		let sessionsRead = 0;
		let hasSets = false;
		training: for await (const session of sessions) {
			if (++sessionsRead > SESSION_BUDGET || !(await roomForTraining(ctx)))
				break;
			for await (const set of ctx.db
				.query("sets")
				.withIndex("by_session", (q) => q.eq("sessionId", session._id))) {
				if (++setsRead > SET_BUDGET || !(await roomForTraining(ctx)))
					break training;
				if (set.userId !== userId) continue;
				hasSets = true;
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
			hasSets ||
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
			records,
			bodyWeight,
		};
	},
});

async function recentRecords(
	ctx: QueryCtx,
	userId: string,
	exerciseOf: (id: string) => ReturnType<typeof resolveExercise>,
) {
	const newest: {
		record: Doc<"oneRepMaxes">;
		kind: "measured" | "estimated";
	}[] = [];
	// Jump over an exercise's entire history, including manual entries.
	let after: string | undefined;
	let legacyRows = 1000;
	// Skip unsourced legacy attempts within one shared allowance for both seeks.
	const firstSourced = async (rows: AsyncIterable<Doc<"oneRepMaxes">>) => {
		for await (const row of rows) {
			if (row.sourceSetId) return row;
			if (
				--legacyRows <= 0 ||
				(await ctx.meta.getTransactionMetrics()).bytesRead.remaining <
					12 * 1024 * 1024
			)
				break;
		}
		return null;
	};
	for (let n = 0; n < RECORD_EXERCISES; n++) {
		const { bytesRead, databaseQueries } =
			await ctx.meta.getTransactionMetrics();
		if (
			bytesRead.remaining < 12 * 1024 * 1024 ||
			databaseQueries.remaining < 32
		)
			break;
		const previous = after;
		const next: Doc<"oneRepMaxes"> | null = await ctx.db
			.query("oneRepMaxes")
			.withIndex("by_user_exercise", (q) => {
				const owned = q.eq("userId", userId);
				return previous === undefined
					? owned
					: owned.gt("exerciseId", previous);
			})
			.first();
		if (!next) break;
		const exerciseId: string = next.exerciseId;
		after = exerciseId;
		const records: Doc<"oneRepMaxes">[] = [];
		for (const source of ["actual", "calculated"] as const) {
			for (const unit of ["kg", "lbs"] as const) {
				const attempts = (value?: number) =>
					ctx.db.query("oneRepMaxes").withIndex("by_best", (q) => {
						const prefix = q
							.eq("userId", userId)
							.eq("exerciseId", exerciseId)
							.eq("source", source)
							.eq("unit", unit);
						return value === undefined ? prefix : prefix.eq("value", value);
					});
				const best = await firstSourced(attempts().order("desc"));
				if (!best) continue;
				// Descending order finds the best value. Ascending order at that
				// value keeps the first performance when several attempts tie.
				records.push((await firstSourced(attempts(best.value))) ?? best);
			}
		}
		if (!records.length) continue;
		const exercise = await exerciseOf(exerciseId);
		if (!exercise) continue;
		const { measured, estimated } = resolveStrengthReferences(
			records.sort((a, b) => a._creationTime - b._creationTime),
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
		const { bytesRead, databaseQueries } =
			await ctx.meta.getTransactionMetrics();
		if (bytesRead.remaining < 5 * 1024 * 1024 || databaseQueries.remaining < 6)
			break;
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
	const weights = await countedWeights(ctx, userId, utcOffsetMinutes);
	return {
		points: weights.filter((row) => row.date >= from).reverse(),
		latest: weights[0] ?? null,
	};
}
