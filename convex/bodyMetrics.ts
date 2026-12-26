import { countsAsWeight, markUncountedWeights } from "@foundry/core";
import {
	getFunctionName,
	paginationResultValidator,
	type WithoutSystemFields,
} from "convex/server";
import { getDocumentSize, v } from "convex/values";
import { components, internal } from "./_generated/api";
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

// Retire this gate and the bounded original-row path only after the
// body-reading backfill has completed on every deployment.
async function pendingOriginals(ctx: QueryCtx, userId: string) {
	const [status] = await ctx.runQuery(components.migrations.lib.getStatus, {
		names: [getFunctionName(internal.migrations.backfillBodyReadings)],
	});
	if (status.isDone) return null;
	const rows: Doc<"bodyMetrics">[] = [];
	let bytes = 0;
	for await (const row of ctx.db
		.query("bodyMetrics")
		.withIndex("by_user_date", (q) => q.eq("userId", userId))
		.order("desc")) {
		rows.push(row);
		bytes += getDocumentSize(row);
		if (rows.length >= 5000 || bytes >= 2 * 1024 * 1024) break;
	}
	return rows;
}

function newestBodyFat(ctx: QueryCtx, userId: string) {
	return ctx.db
		.query("bodyFatReadings")
		.withIndex("by_user_date", (q) => q.eq("userId", userId))
		.order("desc")
		.first();
}

export const latestBodyFat = query({
	args: {},
	returns: v.union(v.number(), v.null()),
	handler: async (ctx) => {
		const userId = await requireUserId(ctx);
		const originals = await pendingOriginals(ctx, userId);
		if (originals)
			return (
				originals.find((row) => row.bodyFatPct !== undefined)?.bodyFatPct ??
				null
			);
		return (await newestBodyFat(ctx, userId))?.bodyFatPct ?? null;
	},
});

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

const DAY = 86400000;

function sameDay(a: number, b: number, offset: number) {
	return (
		Math.floor((a + offset * 60000) / DAY) ===
		Math.floor((b + offset * 60000) / DAY)
	);
}

function manualOnDay(
	ctx: QueryCtx,
	userId: string,
	date: number,
	offset: number,
) {
	const shift = offset * 60000;
	const start = Math.floor((date + shift) / DAY) * DAY - shift;
	return ctx.db
		.query("bodyWeights")
		.withIndex("by_user_source_date", (q) =>
			q
				.eq("userId", userId)
				.eq("source", undefined)
				.gte("date", start)
				.lt("date", start + DAY),
		)
		.order("desc")
		.first();
}

// Only boundary days can be split across pages.
async function countedPage(
	ctx: QueryCtx,
	userId: string,
	offset: number,
	limit: number,
	cursor: string | null,
) {
	const result = await ctx.db
		.query("bodyMetrics")
		.withIndex("by_user_date", (q) => q.eq("userId", userId))
		.order("desc")
		.paginate({
			cursor,
			numItems: limit,
			maximumRowsRead: limit,
			maximumBytesRead: 2 * 1024 * 1024,
		});
	const rows = result.page;
	// A complete first page already contains all manual weights.
	const originals =
		result.isDone && cursor === null ? [] : await pendingOriginals(ctx, userId);
	const manual: { date: number }[] = [];
	for (const row of [rows[0], rows[rows.length - 1]]) {
		if (!row) continue;
		const match = originals
			? originals.find(
					(m) =>
						m.weight !== undefined &&
						!m.source &&
						sameDay(m.date, row.date, offset),
				)
			: await manualOnDay(ctx, userId, row.date, offset);
		if (match) manual.push(match);
	}
	const page = markUncountedWeights(rows, offset).map((row) => {
		if (
			row.source &&
			row.weight !== undefined &&
			manual.some((m) => sameDay(m.date, row.date, offset))
		)
			return { ...row, weightNotCounted: true as const };
		return row;
	});
	return { result: { ...result, page }, originals };
}

/** UTC offsets run from UTC−12:00 to UTC+14:00. */
const MAX_UTC_OFFSET_MINUTES = 14 * 60;

const listedMetric = bodyMetricDocument.extend({
	// On a day with a hand-logged weight, a Health weight does not count.
	weightNotCounted: v.optional(v.literal(true)),
});

// Read weights independently of measurement pages and their note byte caps.
export async function countedWeights(
	ctx: QueryCtx,
	userId: string,
	utcOffsetMinutes: number,
	limit = 1000,
) {
	const originals = await pendingOriginals(ctx, userId);
	const rows: (Doc<"bodyWeights"> | Doc<"bodyMetrics">)[] =
		originals ??
		(await ctx.db
			.query("bodyWeights")
			.withIndex("by_user_date", (q) => q.eq("userId", userId))
			.order("desc")
			.take(limit));
	if (!originals && rows.length === limit) {
		const last = rows[rows.length - 1];
		const manual = await manualOnDay(ctx, userId, last.date, utcOffsetMinutes);
		if (manual && !rows.some((row) => row._id === manual._id))
			rows.push(manual);
	}
	return markUncountedWeights(rows, utcOffsetMinutes).flatMap((row) =>
		countsAsWeight(row)
			? [{ date: row.date, weight: row.weight, unit: row.unit }]
			: [],
	);
}

export const weights = query({
	args: { utcOffsetMinutes: v.number(), latestOnly: v.optional(v.boolean()) },
	returns: v.array(
		v.object({ date: v.number(), weight: v.number(), unit: loadUnit }),
	),
	handler: async (ctx, { utcOffsetMinutes, latestOnly }) => {
		const userId = await requireUserId(ctx);
		checkOffset(utcOffsetMinutes);
		const points = await countedWeights(
			ctx,
			userId,
			utcOffsetMinutes,
			latestOnly ? 1 : 1000,
		);
		return latestOnly ? points.slice(0, 1) : points;
	},
});

export const history = query({
	args: { utcOffsetMinutes: v.number(), cursor: v.union(v.null(), v.string()) },
	returns: paginationResultValidator(listedMetric),
	handler: async (ctx, { utcOffsetMinutes, cursor }) => {
		const userId = await requireUserId(ctx);
		checkOffset(utcOffsetMinutes);
		if (cursor !== null && cursor.length > 8192)
			throw appError("invalid", "cursor");
		return (await countedPage(ctx, userId, utcOffsetMinutes, 50, cursor))
			.result;
	},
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
		const {
			result: { page, isDone },
			originals,
		} = await countedPage(ctx, userId, utcOffsetMinutes, 1000, null);
		// Installed builds search this array for both summary values.
		if (isDone) return page;
		const missing = new Set<Id<"bodyMetrics">>();
		const needWeight = !page.some(countsAsWeight);
		const needFat = !page.some((row) => row.bodyFatPct !== undefined);
		if (originals) {
			const counted = markUncountedWeights(originals, utcOffsetMinutes);
			const weight = counted.find(countsAsWeight);
			const fat = counted.find((row) => row.bodyFatPct !== undefined);
			if (needWeight && weight) missing.add(weight._id);
			if (needFat && fat) missing.add(fat._id);
		} else {
			if (needWeight) {
				const newest = await ctx.db
					.query("bodyWeights")
					.withIndex("by_user_date", (q) => q.eq("userId", userId))
					.order("desc")
					.first();
				if (newest) {
					const manual = newest.source
						? await manualOnDay(ctx, userId, newest.date, utcOffsetMinutes)
						: null;
					missing.add((manual ?? newest).metricId);
				}
			}
			if (needFat) {
				const fat = await newestBodyFat(ctx, userId);
				if (fat) missing.add(fat.metricId);
			}
		}
		for (const id of missing) {
			const row = await ctx.db.get(id);
			if (row?.userId === userId) page.push(row);
		}
		return page.sort(
			(a, b) => b.date - a.date || b._creationTime - a._creationTime,
		);
	},
});

/** The newest entry, skipping a Health weight a manual weight overrules. */
export const latest = query({
	args: { utcOffsetMinutes: v.optional(v.number()) },
	returns: v.union(bodyMetricDocument, v.null()),
	handler: async (ctx, { utcOffsetMinutes = 0 }) => {
		const userId = await requireUserId(ctx);
		checkOffset(utcOffsetMinutes);
		const {
			result: { page: rows },
			originals,
		} = await countedPage(ctx, userId, utcOffsetMinutes, 50, null);
		const first = rows.find((row) => !row.weightNotCounted);
		if (!first) {
			if (!rows.length) return null;
			if (originals)
				return (
					originals.find(
						(row) =>
							!row.source &&
							row.weight !== undefined &&
							sameDay(rows[0].date, row.date, utcOffsetMinutes),
					) ?? null
				);
			const manual = await manualOnDay(
				ctx,
				userId,
				rows[0].date,
				utcOffsetMinutes,
			);
			return manual ? ctx.db.get(manual.metricId) : null;
		}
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
			() =>
				insertMetric(ctx, {
					userId,
					date: args.date ?? Date.now(),
					weight: args.weight,
					unit: args.unit,
					bodyFatPct: args.bodyFatPct,
					measurements: args.measurements,
					notes: args.notes,
				}),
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
