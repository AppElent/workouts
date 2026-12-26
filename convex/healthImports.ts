import {
	bestEffortRank,
	isRealIsoDate,
	validateEnduranceInput,
} from "@foundry/core";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { insertMetric } from "./bodyMetrics";
import { requireUserId } from "./lib/auth";
import { BODY_METRIC_LIMITS } from "./lib/bodyMetricLimits";
import { appError } from "./lib/errors";
import {
	enduranceEnvironment as environment,
	enduranceSport as sport,
} from "./lib/validators";

/**
 * The Apple Health import (ADR 0019). The phone reads Health, shows a review
 * and sends what the user kept; the server writes each record together with
 * its `healthImports` ledger row, so an item imported, unchecked or deleted
 * once never comes back.
 */

const MAX_BATCH = 50;
const MAX_KEYS = 500;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WORKOUT_KEY =
	/^workout:[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/;
const WEIGHT_KEY = /^weight:(\d{4}-\d{2}-\d{2})$/;

function validKey(key: string) {
	if (WORKOUT_KEY.test(key)) return true;
	const day = WEIGHT_KEY.exec(key)?.[1];
	return day !== undefined && isRealIsoDate(day);
}

const workoutItem = v.object({
	kind: v.literal("workout"),
	key: v.string(),
	sport,
	occurredAt: v.number(),
	durationSeconds: v.number(),
	distanceMeters: v.number(),
	environment: v.optional(environment),
	elevationGainMeters: v.optional(v.number()),
	averageHeartRate: v.optional(v.number()),
	maxHeartRate: v.optional(v.number()),
});

const weightItem = v.object({
	kind: v.literal("weight"),
	key: v.string(),
	date: v.number(),
	weightKg: v.number(),
});

/** An item the user left unchecked: remembered, never saved. */
const skippedItem = v.object({ kind: v.literal("skip"), key: v.string() });

/** Which of these keys this account has already seen. */
export const seen = query({
	args: { keys: v.array(v.string()) },
	returns: v.array(v.string()),
	handler: async (ctx, { keys }) => {
		const userId = await requireUserId(ctx);
		if (keys.length > MAX_KEYS) throw appError("invalid", "keys");
		const found: string[] = [];
		for (const key of new Set(keys)) {
			const row = await ctx.db
				.query("healthImports")
				.withIndex("by_user_key", (q) => q.eq("userId", userId).eq("key", key))
				.first();
			if (row) found.push(key);
		}
		return found;
	},
});

/**
 * Saves up to 50 reviewed items. Keys already in the ledger are skipped, so a
 * retry is safe. An item outside the limits of the manual create mutations is
 * counted as failed and not remembered.
 */
export const importItems = mutation({
	args: {
		items: v.array(v.union(workoutItem, weightItem, skippedItem)),
	},
	returns: v.object({
		saved: v.number(),
		skipped: v.number(),
		failed: v.number(),
	}),
	handler: async (ctx, { items }) => {
		const userId = await requireUserId(ctx);
		if (items.length > MAX_BATCH) throw appError("invalid", "items");
		const result = { saved: 0, skipped: 0, failed: 0 };
		const now = Date.now();
		const batchKeys = new Set<string>();
		for (const item of items) {
			if (!validKey(item.key)) throw appError("invalid", "key");
			if (item.kind === "workout" && !item.key.startsWith("workout:"))
				throw appError("invalid", "key");
			if (item.kind === "weight" && !item.key.startsWith("weight:"))
				throw appError("invalid", "key");
			const known =
				batchKeys.has(item.key) ||
				(await ctx.db
					.query("healthImports")
					.withIndex("by_user_key", (q) =>
						q.eq("userId", userId).eq("key", item.key),
					)
					.first()) !== null;
			if (known) {
				result.skipped++;
				continue;
			}
			if (item.kind === "workout") {
				const valid =
					validateEnduranceInput(item, now).ok &&
					(item.maxHeartRate === undefined ||
						(Number.isSafeInteger(item.maxHeartRate) && item.maxHeartRate > 0));
				const duplicate =
					(await ctx.db
						.query("activities")
						.withIndex("by_user_client_entry", (q) =>
							q.eq("userId", userId).eq("clientEntryId", item.key),
						)
						.first()) !== null;
				if (!valid || duplicate) {
					result.failed++;
					continue;
				}
				const activityId = await ctx.db.insert("activities", {
					userId,
					clientEntryId: item.key,
					sport: item.sport,
					occurredAt: item.occurredAt,
					durationSeconds: item.durationSeconds,
					source: "appleHealth",
					createdAt: now,
					updatedAt: now,
				});
				await ctx.db.insert("enduranceActivityDetails", {
					activityId,
					userId,
					distanceMeters: item.distanceMeters,
					environment: item.environment,
					elevationGainMeters: item.elevationGainMeters,
					averageHeartRate: item.averageHeartRate,
					maxHeartRate: item.maxHeartRate,
					...bestEffortRank(item),
				});
			} else if (item.kind === "weight") {
				const { min, max } = BODY_METRIC_LIMITS.weight;
				// The key's day comes from the sample's own zone: within UTC−12
				// to UTC+14 of the measurement.
				const dayStart = Date.parse(
					`${item.key.slice("weight:".length)}T00:00:00Z`,
				);
				if (
					item.date < dayStart - 14 * HOUR_MS ||
					item.date >= dayStart + DAY_MS + 12 * HOUR_MS ||
					!Number.isFinite(item.weightKg) ||
					item.weightKg < min ||
					item.weightKg > max ||
					!Number.isSafeInteger(item.date) ||
					item.date < 0 ||
					item.date > now
				) {
					result.failed++;
					continue;
				}
				await insertMetric(ctx, {
					userId,
					date: item.date,
					weight: item.weightKg,
					unit: "kg",
					source: "appleHealth",
				});
			}
			await ctx.db.insert("healthImports", { userId, key: item.key });
			batchKeys.add(item.key);
			if (item.kind === "skip") result.skipped++;
			else result.saved++;
		}
		return result;
	},
});
