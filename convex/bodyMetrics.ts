import { markUncountedWeights } from "@foundry/core";
import type { WithoutSystemFields } from "convex/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { requireOwned, requireUserId } from "./lib/auth";
import { BODY_METRIC_LIMITS } from "./lib/bodyMetricLimits";
import { bodyMetricDocument } from "./lib/documents";
import { appError } from "./lib/errors";
import { withCreateReceipt } from "./lib/operationReceipt";
import { loadUnit } from "./lib/validators";

function checkLimits(
	values: Partial<Record<keyof typeof BODY_METRIC_LIMITS, number>>,
) {
	for (const [field, value] of Object.entries(values)) {
		if (value === undefined) continue;
		const { min, max } =
			BODY_METRIC_LIMITS[field as keyof typeof BODY_METRIC_LIMITS];
		if (!Number.isFinite(value) || value < min || value > max)
			throw appError("invalid", field);
	}
}

const measurementsValidator = v.optional(
	v.object({
		chest: v.optional(v.number()),
		waist: v.optional(v.number()),
		arms: v.optional(v.number()),
		thighs: v.optional(v.number()),
	}),
);

function readingFor(
	ctx: QueryCtx,
	table: "bodyWeights" | "bodyFatReadings",
	id: Id<"bodyMetrics">,
) {
	return ctx.db
		.query(table)
		.withIndex("by_metric", (q) => q.eq("metricId", id))
		.unique();
}

export async function indexMetric(ctx: MutationCtx, row: Doc<"bodyMetrics">) {
	const { userId, date, weight, unit, source, bodyFatPct } = row;
	const key = { metricId: row._id, created: row._creationTime, userId, date };
	if (weight !== undefined && !(await readingFor(ctx, "bodyWeights", row._id)))
		await ctx.db.insert("bodyWeights", { ...key, weight, unit, source });
	if (
		bodyFatPct !== undefined &&
		!(await readingFor(ctx, "bodyFatReadings", row._id))
	)
		await ctx.db.insert("bodyFatReadings", { ...key, bodyFatPct });
}

export async function insertMetric(
	ctx: MutationCtx,
	values: WithoutSystemFields<Doc<"bodyMetrics">>,
) {
	const id = await ctx.db.insert("bodyMetrics", values);
	if (values.weight !== undefined || values.bodyFatPct !== undefined) {
		const row = await ctx.db.get(id);
		if (row) await indexMetric(ctx, row);
	}
	return id;
}

/** UTC offsets run from UTC−12:00 to UTC+14:00. */
const MAX_UTC_OFFSET_MINUTES = 14 * 60;

const listedMetric = bodyMetricDocument.extend({
	// On a day with a hand-logged weight, a Health weight does not count.
	weightNotCounted: v.optional(v.literal(true)),
});

function checkOffset(utcOffsetMinutes: number) {
	if (
		!Number.isInteger(utcOffsetMinutes) ||
		Math.abs(utcOffsetMinutes) > MAX_UTC_OFFSET_MINUTES
	)
		throw appError("invalid", "utcOffsetMinutes");
}

/**
 * Newest first. Days follow the caller's calendar: `utcOffsetMinutes` is
 * minutes east of UTC; callers that omit it (older builds, connected apps)
 * get UTC days for the manual-over-Health weight rule.
 */
export const list = query({
	args: { utcOffsetMinutes: v.optional(v.number()) },
	returns: v.array(listedMetric),
	handler: async (ctx, { utcOffsetMinutes = 0 }) => {
		const userId = await requireUserId(ctx);
		checkOffset(utcOffsetMinutes);
		const rows = await ctx.db
			.query("bodyMetrics")
			.withIndex("by_user_date", (q) => q.eq("userId", userId))
			.order("desc")
			.collect();
		return markUncountedWeights(rows, utcOffsetMinutes);
	},
});

/** The newest entry, skipping a Health weight a manual weight overrules. */
export const latest = query({
	args: { utcOffsetMinutes: v.optional(v.number()) },
	returns: v.union(bodyMetricDocument, v.null()),
	handler: async (ctx, { utcOffsetMinutes = 0 }) => {
		const userId = await requireUserId(ctx);
		checkOffset(utcOffsetMinutes);
		// A day rarely holds more than a few entries; 50 covers the newest day.
		const rows = await ctx.db
			.query("bodyMetrics")
			.withIndex("by_user_date", (q) => q.eq("userId", userId))
			.order("desc")
			.take(50);
		const first = markUncountedWeights(rows, utcOffsetMinutes).find(
			(row) => !row.weightNotCounted,
		);
		if (!first) return null;
		const { weightNotCounted: _skipped, ...row } = first;
		return row;
	},
});

export const add = mutation({
	args: {
		operationId: v.optional(v.string()),
		// Connected apps back-date a measurement they were told about.
		date: v.optional(v.number()),
		weight: v.optional(v.number()),
		unit: loadUnit,
		bodyFatPct: v.optional(v.number()),
		measurements: measurementsValidator,
		notes: v.optional(v.string()),
	},
	returns: v.id("bodyMetrics"),
	handler: async (ctx, { operationId, ...args }) => {
		const userId = await requireUserId(ctx);
		checkLimits({
			weight: args.weight,
			bodyFatPct: args.bodyFatPct,
			...args.measurements,
		});
		if (
			args.weight === undefined &&
			args.bodyFatPct === undefined &&
			!args.measurements
		)
			throw appError("empty");
		return withCreateReceipt(
			ctx,
			userId,
			{ operationId, kind: "bodyMetric", payload: args },
			() => {
				if (args.notes && args.notes.length > 16_384)
					throw appError("invalid", "notes");
				return insertMetric(ctx, {
					userId,
					date: args.date ?? Date.now(),
					weight: args.weight,
					unit: args.unit,
					bodyFatPct: args.bodyFatPct,
					measurements: args.measurements,
					notes: args.notes,
				});
			},
		);
	},
});

export const remove = mutation({
	args: { id: v.id("bodyMetrics") },
	returns: v.null(),
	handler: async (ctx, { id }) => {
		const userId = await requireUserId(ctx);
		await requireOwned(ctx, userId, id);
		for (const table of ["bodyWeights", "bodyFatReadings"] as const) {
			const reading = await readingFor(ctx, table, id);
			if (reading) await ctx.db.delete(reading._id);
		}
		await ctx.db.delete(id);
	},
});
