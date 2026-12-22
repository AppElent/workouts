import {
	type MigrationFunctionReference,
	Migrations,
} from "@convex-dev/migrations";
import { components } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import { internalQuery } from "./_generated/server";
import schema from "./schema";

export const migrations = new Migrations<DataModel, typeof schema>(
	components.migrations,
	{ schema },
);

// Every migration a deploy runs, in order: the deploy runs `runAll`, then waits
// on `status` until each one is complete. Empty between backfills; a widen step
// adds its backfill here (`docs/standards/convex.md` § Migrations). While it is
// empty, `runAll` throws when run by hand; the deploy steps skip it.
const series: MigrationFunctionReference[] = [];

export const runAll = migrations.runner(series);

export const status = internalQuery({
	args: {},
	handler: (ctx) => migrations.getStatus(ctx, { migrations: series }),
});
