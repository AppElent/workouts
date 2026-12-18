import {
	type MigrationFunctionReference,
	Migrations,
} from "@convex-dev/migrations";
import { bestEffortRank } from "@foundry/core";
import { components, internal } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import { internalQuery } from "./_generated/server";
import schema from "./schema";

export const migrations = new Migrations<DataModel, typeof schema>(
	components.migrations,
	{ schema },
);

/**
 * Fills the best-effort ranking on details saved before APP-1860, so
 * `enduranceActivities.bestEfforts` can read it from an index. Retired by the
 * narrow PR that makes `sport` and `occurredAt` required (APP-1860 follow-up).
 * A row whose Activity is gone is deleted: nothing can read it, and left
 * unranked it would keep its user on the capped fallback read.
 */
export const backfillBestEffortRank = migrations.define({
	table: "enduranceActivityDetails",
	migrateOne: async (ctx, detail) => {
		if (detail.sport !== undefined && detail.occurredAt !== undefined) return;
		const activity = await ctx.db.get(detail.activityId);
		if (!activity) {
			await ctx.db.delete(detail._id);
			return;
		}
		return bestEffortRank({
			sport: activity.sport,
			occurredAt: activity.occurredAt,
			distanceMeters: detail.distanceMeters,
			durationSeconds: activity.durationSeconds,
		});
	},
});

// Every migration a deploy runs, in order: the deploy runs `runAll`, then waits
// on `status` until each one is complete.
const series: MigrationFunctionReference[] = [
	internal.migrations.backfillBestEffortRank,
];

export const runAll = migrations.runner(series);

export const status = internalQuery({
	args: {},
	handler: (ctx) => migrations.getStatus(ctx, { migrations: series }),
});
