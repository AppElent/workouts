import {
	BEST_EFFORT_KINDS,
	BEST_EFFORT_PACE_BANDS,
	bestEffortRank,
	bestEfforts as findBestEfforts,
	validateEnduranceInput,
} from "@foundry/core";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { getOwned, requireOwned, requireUserId } from "./lib/auth";
import { appError, checked } from "./lib/errors";
import {
	enduranceEnvironment as environment,
	literals,
	recordSource,
	enduranceSport as sport,
} from "./lib/validators";

const requiredFields = {
	occurredAt: v.number(),
	durationSeconds: v.number(),
	distanceMeters: v.number(),
};

const optionalFields = {
	title: v.optional(v.string()),
	notes: v.optional(v.string()),
	environment: v.optional(environment),
	elevationGainMeters: v.optional(v.number()),
	averageHeartRate: v.optional(v.number()),
	effort: v.optional(v.number()),
};

const editableFields = {
	title: v.optional(v.union(v.string(), v.null())),
	notes: v.optional(v.union(v.string(), v.null())),
	environment: v.optional(v.union(environment, v.null())),
	elevationGainMeters: v.optional(v.union(v.number(), v.null())),
	averageHeartRate: v.optional(v.union(v.number(), v.null())),
	effort: v.optional(v.union(v.number(), v.null())),
};

const detailReturn = v.union(
	v.null(),
	v.object({
		id: v.id("activities"),
		sport,
		occurredAt: v.number(),
		durationSeconds: v.number(),
		distanceMeters: v.number(),
		title: v.optional(v.string()),
		notes: v.optional(v.string()),
		environment: v.optional(environment),
		elevationGainMeters: v.optional(v.number()),
		averageHeartRate: v.optional(v.number()),
		maxHeartRate: v.optional(v.number()),
		effort: v.optional(v.number()),
		source: v.optional(recordSource),
		createdAt: v.number(),
		updatedAt: v.number(),
	}),
);

async function requireDetails(ctx: QueryCtx, activityId: Id<"activities">) {
	const details = await ctx.db
		.query("enduranceActivityDetails")
		.withIndex("by_activity", (q) => q.eq("activityId", activityId))
		.unique();
	if (!details)
		throw new Error(`Activity ${activityId} has no endurance details`);
	return details;
}

export const create = mutation({
	args: {
		clientEntryId: v.string(),
		sport,
		...requiredFields,
		...optionalFields,
	},
	returns: v.id("activities"),
	handler: async (ctx, args) => {
		const userId = await requireUserId(ctx);
		if (!args.clientEntryId.trim() || args.clientEntryId.length > 200)
			throw appError("invalid", "clientEntryId");
		checked(validateEnduranceInput(args));
		const existing = await ctx.db
			.query("activities")
			.withIndex("by_user_client_entry", (q) =>
				q.eq("userId", userId).eq("clientEntryId", args.clientEntryId),
			)
			.unique();
		if (existing) {
			const saved = await requireDetails(ctx, existing._id);
			const matches =
				existing.sport === args.sport &&
				existing.occurredAt === args.occurredAt &&
				existing.durationSeconds === args.durationSeconds &&
				existing.title === args.title &&
				existing.notes === args.notes &&
				saved.distanceMeters === args.distanceMeters &&
				saved.environment === args.environment &&
				saved.elevationGainMeters === args.elevationGainMeters &&
				saved.averageHeartRate === args.averageHeartRate &&
				saved.effort === args.effort;
			if (!matches) throw appError("operationConflict");
			return existing._id;
		}
		const now = Date.now();
		const id = await ctx.db.insert("activities", {
			userId,
			clientEntryId: args.clientEntryId,
			sport: args.sport,
			occurredAt: args.occurredAt,
			durationSeconds: args.durationSeconds,
			title: args.title,
			notes: args.notes,
			createdAt: now,
			updatedAt: now,
		});
		await ctx.db.insert("enduranceActivityDetails", {
			activityId: id,
			userId,
			distanceMeters: args.distanceMeters,
			environment: args.environment,
			elevationGainMeters: args.elevationGainMeters,
			averageHeartRate: args.averageHeartRate,
			effort: args.effort,
			...bestEffortRank(args),
		});
		return id;
	},
});

export const get = query({
	args: { id: v.id("activities") },
	returns: detailReturn,
	handler: async (ctx, { id }) => {
		const userId = await requireUserId(ctx);
		const activity = await getOwned(ctx, userId, id);
		if (!activity) return null;
		const detail = await requireDetails(ctx, id);
		return {
			id,
			sport: activity.sport,
			occurredAt: activity.occurredAt,
			durationSeconds: activity.durationSeconds,
			distanceMeters: detail.distanceMeters,
			title: activity.title,
			notes: activity.notes,
			environment: detail.environment,
			elevationGainMeters: detail.elevationGainMeters,
			averageHeartRate: detail.averageHeartRate,
			maxHeartRate: detail.maxHeartRate,
			effort: detail.effort,
			source: activity.source,
			createdAt: activity.createdAt,
			updatedAt: activity.updatedAt,
		};
	},
});

export const update = mutation({
	args: { id: v.id("activities"), ...requiredFields, ...editableFields },
	returns: v.null(),
	handler: async (ctx, { id, ...input }) => {
		const userId = await requireUserId(ctx);
		const activity = await requireOwned(ctx, userId, id);
		checked(validateEnduranceInput(input));
		const detail = await requireDetails(ctx, id);
		await ctx.db.patch(id, {
			occurredAt: input.occurredAt,
			durationSeconds: input.durationSeconds,
			title: input.title === null ? undefined : (input.title ?? activity.title),
			notes: input.notes === null ? undefined : (input.notes ?? activity.notes),
			updatedAt: Date.now(),
		});
		await ctx.db.patch(detail._id, {
			...bestEffortRank({ ...input, sport: activity.sport }),
			distanceMeters: input.distanceMeters,
			environment:
				input.environment === null
					? undefined
					: (input.environment ?? detail.environment),
			elevationGainMeters:
				input.elevationGainMeters === null
					? undefined
					: (input.elevationGainMeters ?? detail.elevationGainMeters),
			averageHeartRate:
				input.averageHeartRate === null
					? undefined
					: (input.averageHeartRate ?? detail.averageHeartRate),
			effort:
				input.effort === null ? undefined : (input.effort ?? detail.effort),
		});
		return null;
	},
});

export const remove = mutation({
	args: { id: v.id("activities") },
	returns: v.null(),
	handler: async (ctx, { id }) => {
		const userId = await requireUserId(ctx);
		await requireOwned(ctx, userId, id);
		const detail = await ctx.db
			.query("enduranceActivityDetails")
			.withIndex("by_activity", (q) => q.eq("activityId", id))
			.unique();
		if (detail) await ctx.db.delete(detail._id);
		await ctx.db.delete(id);
		return null;
	},
});

/** Enough rows per index range for the "at least two qualifying" rule. */
const BEST_EFFORT_TAKE = 2;

/**
 * Best efforts from whole Activities (ADR 0019): computed on every read from
 * per-Activity ranking written with the Activity (APP-1860), so an edit or
 * delete corrects them at once, at any history length. Reads a few index rows;
 * `@foundry/core` still makes the exact comparison and applies the rules.
 */
export const bestEfforts = query({
	args: {},
	returns: v.array(
		v.object({
			kind: literals(BEST_EFFORT_KINDS),
			id: v.id("activities"),
			occurredAt: v.number(),
			distanceMeters: v.number(),
			durationSeconds: v.number(),
		}),
	),
	handler: async (ctx) => {
		const userId = await requireUserId(ctx);
		const unranked = await ctx.db
			.query("enduranceActivityDetails")
			.withIndex("by_user_sport_distance", (q) =>
				q.eq("userId", userId).eq("sport", undefined),
			)
			.first();
		const candidates = unranked
			? await unrankedCandidates(ctx, userId)
			: await rankedCandidates(ctx, userId);
		return findBestEfforts(candidates).map((effort) => ({
			kind: effort.kind,
			id: effort.id as Id<"activities">,
			occurredAt: effort.occurredAt,
			distanceMeters: effort.distanceMeters,
			durationSeconds: effort.durationSeconds,
		}));
	},
});

type Detail = Doc<"enduranceActivityDetails">;

/**
 * The fastest runs of each pace band and the longest rides, plus the earliest
 * ride that ties the longest (the distance index orders ties newest first).
 */
async function rankedCandidates(ctx: QueryCtx, userId: string) {
	const details = ctx.db.query("enduranceActivityDetails");
	const runs = await Promise.all(
		BEST_EFFORT_PACE_BANDS.map((band) =>
			details
				.withIndex("by_user_sport_band_pace", (q) =>
					q
						.eq("userId", userId)
						.eq("sport", "running")
						.eq("paceBandMeters", band),
				)
				.take(BEST_EFFORT_TAKE),
		),
	);
	const rides = await details
		.withIndex("by_user_sport_distance", (q) =>
			q.eq("userId", userId).eq("sport", "cycling"),
		)
		.order("desc")
		.take(BEST_EFFORT_TAKE);
	const longest = rides[0];
	const earliestLongest = longest
		? await details
				.withIndex("by_user_sport_distance", (q) =>
					q
						.eq("userId", userId)
						.eq("sport", "cycling")
						.eq("distanceMeters", longest.distanceMeters),
				)
				.first()
		: null;
	const found = new Map<Id<"activities">, Detail>();
	for (const detail of [...runs.flat(), ...rides, earliestLongest])
		if (detail) found.set(detail.activityId, detail);
	const candidates = await Promise.all(
		[...found.values()].map(async (detail) => {
			const activity = await ctx.db.get(detail.activityId);
			return activity ? [candidate(activity, detail.distanceMeters)] : [];
		}),
	);
	return candidates.flat();
}

/**
 * The read from before APP-1860, while any of the user's rows still lacks the
 * ranking. Retired with the `backfillBestEffortRank` migration's narrow step.
 * Bounded by two index ranges joined in memory; an Activity without details
 * is skipped rather than failing every badge.
 */
const UNRANKED_SCAN = 4000;

async function unrankedCandidates(ctx: QueryCtx, userId: string) {
	const activities = await ctx.db
		.query("activities")
		.withIndex("by_user_occurred_at", (q) => q.eq("userId", userId))
		.order("desc")
		.take(UNRANKED_SCAN);
	const details = await ctx.db
		.query("enduranceActivityDetails")
		.withIndex("by_user", (q) => q.eq("userId", userId))
		.take(UNRANKED_SCAN);
	const distanceById = new Map(
		details.map((detail) => [detail.activityId, detail.distanceMeters]),
	);
	return activities.flatMap((activity) => {
		const distanceMeters = distanceById.get(activity._id);
		return distanceMeters === undefined
			? []
			: [candidate(activity, distanceMeters)];
	});
}

function candidate(activity: Doc<"activities">, distanceMeters: number) {
	return {
		id: activity._id,
		sport: activity.sport,
		occurredAt: activity.occurredAt,
		durationSeconds: activity.durationSeconds,
		distanceMeters,
	};
}
