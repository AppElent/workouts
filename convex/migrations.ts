import {
	type MigrationFunctionReference,
	Migrations,
} from "@convex-dev/migrations";
import { components, internal } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import { internalQuery } from "./_generated/server";
import { indexMetric } from "./bodyMetrics";
import schema from "./schema";

export const migrations = new Migrations<DataModel, typeof schema>(
	components.migrations,
	{ schema },
);

// Retire after the narrow PR merges and all deployments confirm completion.
export const backfillBodyReadings = migrations.define({
	table: "bodyMetrics",
	batchSize: 8,
	customRange: (q) => q.withIndex("by_user_date").order("desc"),
	migrateOne: async (ctx, row) => {
		await indexMetric(ctx, row);
	},
});
const series: MigrationFunctionReference[] = [
	internal.migrations.backfillBodyReadings,
];

export const runAll = migrations.runner(series);

export const status = internalQuery({
	args: {},
	handler: (ctx) => migrations.getStatus(ctx, { migrations: series }),
});
