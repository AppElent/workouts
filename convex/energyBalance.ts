import {
	countsAsWeight,
	dailyWeights,
	type EnergyBalance,
	energyBalanceWindow,
	estimateEnergyBalance,
	type IsoDate,
	isGoalRate,
	isoDateAt,
	markUncountedWeights,
	type NutritionGoal,
	nextMonday,
	shiftIsoDate,
	toKg,
	totalNutrients,
	validateNutritionGoals,
} from "@foundry/core";
import { v } from "convex/values";
import { mutation, type QueryCtx, query } from "./_generated/server";
import { requireUserId } from "./lib/auth";
import { assertIsoDate } from "./lib/diaryDays";
import { appError, checked } from "./lib/errors";
import { readGoalHistory, writeGoalVersion } from "./lib/goalHistory";

/**
 * The weekly check-in (ADR 0021): expenditure from intake and body weight,
 * never from Activities. Goals change only through `accept`.
 */

const MAX_ENTRIES_PER_DAY = 500;
const MAX_BODY_METRICS = 2000;
const MAX_UTC_OFFSET_MINUTES = 14 * 60;
const MINUTE_MS = 60_000;

function checkArgs(today: string, utcOffsetMinutes: number) {
	assertIsoDate(today, "today");
	if (
		!Number.isInteger(utcOffsetMinutes) ||
		Math.abs(utcOffsetMinutes) > MAX_UTC_OFFSET_MINUTES
	)
		throw appError("invalid", "utcOffsetMinutes");
}

/** The instant a local day starts, for the caller's current offset. */
function dayStart(date: IsoDate, utcOffsetMinutes: number) {
	return Date.parse(`${date}T00:00:00Z`) - utcOffsetMinutes * MINUTE_MS;
}

async function readEstimate(
	ctx: QueryCtx,
	userId: string,
	today: IsoDate,
	utcOffsetMinutes: number,
) {
	const { from, to } = energyBalanceWindow(today);
	const dates: IsoDate[] = [];
	for (let date = from; date <= to; date = shiftIsoDate(date, 1))
		dates.push(date);
	const [exclusions, metrics, preference] = await Promise.all([
		ctx.db
			.query("nutritionDayExclusions")
			.withIndex("by_user_date", (q) =>
				q.eq("userId", userId).gte("date", from).lte("date", to),
			)
			.take(dates.length),
		ctx.db
			.query("bodyMetrics")
			.withIndex("by_user_date", (q) =>
				q
					.eq("userId", userId)
					.gte("date", dayStart(from, utcOffsetMinutes))
					.lt("date", dayStart(shiftIsoDate(today, 1), utcOffsetMinutes)),
			)
			// A few metrics a day at most; past the cap (a bad import) keep the
			// newest, so today's weight still counts and Home stays usable.
			.order("desc")
			.take(MAX_BODY_METRICS + 1),
		ctx.db
			.query("nutritionGoalPreferences")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.unique(),
	]);
	if (metrics.length > MAX_BODY_METRICS) {
		// The cap cut a local day in two: drop that day whole, so a kept Apple
		// Health weight never stands in for a dropped hand-logged one (ADR 0019).
		metrics.length = MAX_BODY_METRICS;
		const cutDay = isoDateAt(
			metrics[metrics.length - 1].date,
			utcOffsetMinutes,
		);
		while (
			metrics.length > 0 &&
			isoDateAt(metrics[metrics.length - 1].date, utcOffsetMinutes) === cutDay
		)
			metrics.pop();
	}
	metrics.reverse();
	const excluded = new Set(exclusions.map((row) => row.date));
	const days = [];
	for (const date of dates) {
		const entries = await ctx.db
			.query("nutritionDiaryEntries")
			.withIndex("by_user_date", (q) => q.eq("userId", userId).eq("date", date))
			.take(MAX_ENTRIES_PER_DAY + 1);
		// A day past the cap is not known in full, so it does not count; the
		// check-in still answers instead of failing Home.
		const overflow = entries.length > MAX_ENTRIES_PER_DAY;
		const energy = totalNutrients(entries.slice(0, MAX_ENTRIES_PER_DAY)).energy;
		days.push({
			date,
			entryCount: entries.length,
			energy: energy.amount,
			energyIncomplete: energy.incomplete || overflow,
			excluded: excluded.has(date),
		});
	}
	const weighIns = markUncountedWeights(metrics, utcOffsetMinutes).flatMap(
		(row) =>
			countsAsWeight(row)
				? [
						{
							date: isoDateAt(row.date, utcOffsetMinutes),
							weight: toKg(row.weight, row.unit),
							source:
								row.source === "appleHealth"
									? ("appleHealth" as const)
									: undefined,
						},
					]
				: [],
	);
	const goalRate = preference?.goalRate ?? 0;
	const estimate: EnergyBalance = estimateEnergyBalance({
		today,
		days,
		weighIns,
		weeklyRateKg: goalRate,
	});
	// Today's weight never counts until tomorrow; the card confirms the latest
	// one saved (a hand-logged weight beats Apple Health, as the estimate reads).
	const todays = weighIns.filter((row) => row.date === today);
	const manualToday = todays.filter((row) => row.source !== "appleHealth");
	const counted = manualToday.length > 0 ? manualToday : todays;
	const latestToday = counted[counted.length - 1];
	// Tomorrow's window gains today and loses its oldest day, so a weight from
	// that day stops counting just as today's starts.
	const tomorrow = energyBalanceWindow(shiftIsoDate(today, 1));
	return {
		estimate,
		goalRate,
		checkInAppliedFrom: preference?.checkInAppliedFrom,
		weighedInToday: todays.length > 0,
		todayWeight: latestToday?.weight ?? null,
		weighInDaysTomorrow: dailyWeights(
			weighIns.filter(
				(row) => row.date >= tomorrow.from && row.date <= tomorrow.to,
			),
		).length,
	};
}

function energyTarget(goals: readonly NutritionGoal[]) {
	return goals.find(
		(goal) => goal.nutrient === "energy" && goal.direction === "max",
	)?.target;
}

const counts = {
	from: v.string(),
	to: v.string(),
	completeDays: v.number(),
	weighInDays: v.number(),
};

/** A mutable copy, as the validator's types want. */
function copyEstimate(estimate: EnergyBalance) {
	switch (estimate.status) {
		case "ready":
			return { ...estimate, lowDays: [...estimate.lowDays] };
		case "notEnoughData":
			return { ...estimate, missing: { ...estimate.missing } };
		case "unsteady":
			return { ...estimate };
	}
}

/**
 * The Monday a check-in made `today` applies from: next Monday, or a later
 * Monday a check-in was already accepted for. Around midnight two devices in
 * different time zones see different Mondays; once the later one is
 * applied, the earlier device follows it instead of writing its own week.
 */
function checkInMonday(today: IsoDate, appliedFrom: string | undefined) {
	const next = nextMonday(today);
	return appliedFrom !== undefined && appliedFrom > next
		? (appliedFrom as IsoDate)
		: next;
}

/**
 * The calorie goal in force on `effectiveFrom` once its check-in is applied:
 * accepted for that Monday, its goal version still starting then. Undefined
 * when that week is not applied, or its calorie goal was removed since, so
 * the check-in can be applied again.
 */
async function appliedTarget(
	ctx: QueryCtx,
	userId: string,
	effectiveFrom: IsoDate,
	appliedFrom: string | undefined,
) {
	if (appliedFrom !== effectiveFrom) return undefined;
	const version = await ctx.db
		.query("nutritionGoalVersions")
		.withIndex("by_user_effectiveFrom", (q) =>
			q.eq("userId", userId).eq("effectiveFrom", effectiveFrom),
		)
		.first();
	if (version === null) return undefined;
	const goalsOn = await readGoalHistory(
		ctx,
		userId,
		effectiveFrom,
		effectiveFrom,
	);
	const resolved = goalsOn(effectiveFrom);
	return resolved.basis === "effective"
		? energyTarget(resolved.goals)
		: undefined;
}

export const checkIn = query({
	args: { today: v.string(), utcOffsetMinutes: v.number() },
	returns: v.object({
		estimate: v.union(
			v.object({
				...counts,
				status: v.literal("notEnoughData"),
				missing: v.object({ completeDays: v.number(), weighIns: v.number() }),
			}),
			v.object({
				...counts,
				status: v.literal("unsteady"),
				weeklyChangeKg: v.number(),
			}),
			v.object({
				...counts,
				status: v.literal("ready"),
				averageIntake: v.number(),
				expenditure: v.number(),
				trendWeight: v.number(),
				weeklyChangeKg: v.number(),
				proposedTarget: v.number(),
				floored: v.boolean(),
				lowDays: v.array(v.string()),
			}),
		),
		goalRate: v.number(),
		weighedInToday: v.boolean(),
		/** Today's weight in kg, which counts from tomorrow; null before a weigh-in. */
		todayWeight: v.union(v.number(), v.null()),
		/** Weigh-in days the estimate will read tomorrow if nothing else is logged. */
		weighInDaysTomorrow: v.number(),
		/** Where an accepted proposal starts: next Monday, or a later Monday already applied from a device in another time zone. */
		effectiveFrom: v.string(),
		/** The calorie goal in force on `effectiveFrom` today, if any. */
		currentTarget: v.union(v.number(), v.null()),
		/** The person accepted a check-in for `effectiveFrom`, its goal version still starts then and has a calorie goal. */
		applied: v.boolean(),
	}),
	handler: async (ctx, { today, utcOffsetMinutes }) => {
		const userId = await requireUserId(ctx);
		checkArgs(today, utcOffsetMinutes);
		const result = await readEstimate(ctx, userId, today, utcOffsetMinutes);
		const effectiveFrom = checkInMonday(today, result.checkInAppliedFrom);
		const [goalsOn, version] = await Promise.all([
			readGoalHistory(ctx, userId, effectiveFrom, effectiveFrom),
			ctx.db
				.query("nutritionGoalVersions")
				.withIndex("by_user_effectiveFrom", (q) =>
					q.eq("userId", userId).eq("effectiveFrom", effectiveFrom),
				)
				.first(),
		]);
		const resolved = goalsOn(effectiveFrom);
		const current =
			resolved.basis === "effective" ? energyTarget(resolved.goals) : undefined;
		return {
			goalRate: result.goalRate,
			weighedInToday: result.weighedInToday,
			todayWeight: result.todayWeight,
			weighInDaysTomorrow: result.weighInDaysTomorrow,
			estimate: copyEstimate(result.estimate),
			effectiveFrom,
			currentTarget: current ?? null,
			// Tied to the accepted week, not the moving estimate: logging more
			// after Accept must not offer the same check-in again.
			// A calorie goal removed since then offers the check-in again.
			applied:
				current !== undefined &&
				version !== null &&
				result.checkInAppliedFrom === effectiveFrom,
		};
	},
});

/** Counts a logged day toward the estimate again, or stops counting it. */
export const setDayCounted = mutation({
	args: { date: v.string(), counted: v.boolean() },
	returns: v.null(),
	handler: async (ctx, { date, counted }) => {
		const userId = await requireUserId(ctx);
		assertIsoDate(date, "date");
		const existing = await ctx.db
			.query("nutritionDayExclusions")
			.withIndex("by_user_date", (q) => q.eq("userId", userId).eq("date", date))
			.first();
		if (counted && existing) await ctx.db.delete(existing._id);
		if (!counted && !existing)
			await ctx.db.insert("nutritionDayExclusions", { userId, date });
		return null;
	},
});

export const setGoalRate = mutation({
	args: { goalRate: v.number() },
	returns: v.null(),
	handler: async (ctx, { goalRate }) => {
		const userId = await requireUserId(ctx);
		if (!isGoalRate(goalRate)) throw appError("invalid", "goalRate");
		const existing = await ctx.db
			.query("nutritionGoalPreferences")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.unique();
		if (existing) await ctx.db.patch(existing._id, { goalRate });
		else
			await ctx.db.insert("nutritionGoalPreferences", {
				userId,
				// Empty means the default order, as `nutritionGoals.forDate` reads it.
				displayOrder: [],
				goalRate,
			});
		return null;
	},
});

/**
 * Applies the check-in's proposal from next Monday (see `checkInMonday`): a goal version with the
 * calorie goal replaced and every other goal kept. `proposedTarget` is what
 * the person saw; a different estimate now refuses with `operationConflict`.
 */
export const accept = mutation({
	args: {
		today: v.string(),
		utcOffsetMinutes: v.number(),
		proposedTarget: v.number(),
	},
	returns: v.object({ effectiveFrom: v.string(), target: v.number() }),
	handler: async (ctx, { today, utcOffsetMinutes, proposedTarget }) => {
		const userId = await requireUserId(ctx);
		checkArgs(today, utcOffsetMinutes);
		// A proposal from a card left open past midnight would otherwise write
		// a goal from an old Monday, possibly today's.
		if (today !== isoDateAt(Date.now(), utcOffsetMinutes))
			throw appError("operationConflict", "today");
		const preference = await ctx.db
			.query("nutritionGoalPreferences")
			.withIndex("by_user", (q) => q.eq("userId", userId))
			.unique();
		const appliedFrom = preference?.checkInAppliedFrom;
		const effectiveFrom = checkInMonday(today, appliedFrom);
		// The same check-in on another device, or a second tap: report the
		// saved goal instead of writing it again from a moved estimate.
		const applied = await appliedTarget(
			ctx,
			userId,
			effectiveFrom,
			appliedFrom,
		);
		if (applied !== undefined) return { effectiveFrom, target: applied };
		// Only ever write the Monday this device's proposal was for: a later
		// Monday applied elsewhere, whose goal was removed since, is not the
		// week the person approved here.
		if (effectiveFrom !== nextMonday(today))
			throw appError("operationConflict", "effectiveFrom");
		const { estimate } = await readEstimate(
			ctx,
			userId,
			today,
			utcOffsetMinutes,
		);
		if (estimate.status !== "ready") throw appError("invalid", "estimate");
		if (estimate.proposedTarget !== proposedTarget)
			throw appError("operationConflict", "proposedTarget");
		const goalsOn = await readGoalHistory(
			ctx,
			userId,
			effectiveFrom,
			effectiveFrom,
		);
		const resolved = goalsOn(effectiveFrom);
		const kept = resolved.goals.filter(
			(goal) =>
				goal.nutrient !== "energy" ||
				// Keep a calorie minimum only while it stays under the new goal.
				(goal.direction === "min" && goal.target <= proposedTarget),
		);
		const goals: NutritionGoal[] = [
			...kept,
			{ nutrient: "energy", direction: "max", target: proposedTarget },
		];
		checked(validateNutritionGoals(goals));
		await writeGoalVersion(ctx, userId, goals, effectiveFrom);
		if (preference) {
			await ctx.db.patch(preference._id, {
				checkInAppliedFrom: effectiveFrom,
			});
		} else
			await ctx.db.insert("nutritionGoalPreferences", {
				userId,
				displayOrder: [],
				checkInAppliedFrom: effectiveFrom,
			});
		return { effectiveFrom, target: proposedTarget };
	},
});
