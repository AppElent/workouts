import type { AppErrorCode } from "@foundry/core";
import type { GenericTableInfo, Query } from "convex/server";
import { v } from "convex/values";
import type { Id, TableNames } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { appError } from "./errors";
import { literals } from "./validators";

type Db = QueryCtx["db"];

/**
 * Every account-owned table, read through its user index. `export: false`
 * marks bookkeeping (receipts, counters, versions) that carries no personal
 * content of its own; `preference` survives a test-data reset.
 */
const sources = {
	// First, so an account on its way out loses its watches' keys first.
	watchDevices: {
		export: false,
		read: (db: Db, u: string) =>
			db.query("watchDevices").withIndex("by_user", (q) => q.eq("userId", u)),
	},
	nutritionFoodPhotos: {
		export: false,
		read: (db: Db, u: string) =>
			db
				.query("nutritionFoodPhotos")
				.withIndex("by_user", (q) => q.eq("userId", u)),
	},
	workoutSessions: {
		read: (db: Db, u: string) =>
			db
				.query("workoutSessions")
				.withIndex("by_user", (q) => q.eq("userId", u)),
	},
	routines: {
		read: (db: Db, u: string) =>
			db.query("routines").withIndex("by_user", (q) => q.eq("userId", u)),
	},
	trainingRotations: {
		read: (db: Db, u: string) =>
			db
				.query("trainingRotations")
				.withIndex("by_user", (q) => q.eq("userId", u)),
	},
	sets: {
		read: (db: Db, u: string) =>
			db.query("sets").withIndex("by_user", (q) => q.eq("userId", u)),
	},
	oneRepMaxes: {
		read: (db: Db, u: string) =>
			db.query("oneRepMaxes").withIndex("by_user", (q) => q.eq("userId", u)),
	},
	bodyWeights: {
		export: false,
		read: (db: Db, u: string) =>
			db
				.query("bodyWeights")
				.withIndex("by_user_date", (q) => q.eq("userId", u)),
	},
	bodyFatReadings: {
		export: false,
		read: (db: Db, u: string) =>
			db
				.query("bodyFatReadings")
				.withIndex("by_user_date", (q) => q.eq("userId", u)),
	},
	bodyMetrics: {
		read: (db: Db, u: string) =>
			db.query("bodyMetrics").withIndex("by_user", (q) => q.eq("userId", u)),
	},
	wodResults: {
		read: (db: Db, u: string) =>
			db.query("wodResults").withIndex("by_user", (q) => q.eq("userId", u)),
	},
	wods: {
		read: (db: Db, u: string) =>
			db.query("wods").withIndex("by_user", (q) => q.eq("userId", u)),
	},
	exercises: {
		read: (db: Db, u: string) =>
			db.query("exercises").withIndex("by_user", (q) => q.eq("userId", u)),
	},
	activities: {
		read: (db: Db, u: string) =>
			db
				.query("activities")
				.withIndex("by_user_occurred_at", (q) => q.eq("userId", u)),
	},
	enduranceActivityDetails: {
		read: (db: Db, u: string) =>
			db
				.query("enduranceActivityDetails")
				.withIndex("by_user", (q) => q.eq("userId", u)),
	},
	enduranceGoals: {
		read: (db: Db, u: string) =>
			db
				.query("enduranceGoals")
				.withIndex("by_user_sport", (q) => q.eq("userId", u)),
	},
	healthImports: {
		export: false,
		read: (db: Db, u: string) =>
			db
				.query("healthImports")
				.withIndex("by_user_key", (q) => q.eq("userId", u)),
	},
	strengthLogReceipts: {
		export: false,
		read: (db: Db, u: string) =>
			db
				.query("strengthLogReceipts")
				.withIndex("by_user_and_operation", (q) => q.eq("userId", u)),
	},
	operationReceipts: {
		export: false,
		read: (db: Db, u: string) =>
			db
				.query("operationReceipts")
				.withIndex("by_user_and_operation", (q) => q.eq("userId", u)),
	},
	nutritionDiaryEntries: {
		read: (db: Db, u: string) =>
			db
				.query("nutritionDiaryEntries")
				.withIndex("by_user", (q) => q.eq("userId", u)),
	},
	nutritionDiaryOperationReceipts: {
		export: false,
		read: (db: Db, u: string) =>
			db
				.query("nutritionDiaryOperationReceipts")
				.withIndex("by_user_and_operation", (q) => q.eq("userId", u)),
	},
	nutritionDiaryDayVersions: {
		export: false,
		read: (db: Db, u: string) =>
			db
				.query("nutritionDiaryDayVersions")
				.withIndex("by_user_date", (q) => q.eq("userId", u)),
	},
	nutritionDayExclusions: {
		read: (db: Db, u: string) =>
			db
				.query("nutritionDayExclusions")
				.withIndex("by_user_date", (q) => q.eq("userId", u)),
	},
	nutritionGoals: {
		read: (db: Db, u: string) =>
			db.query("nutritionGoals").withIndex("by_user", (q) => q.eq("userId", u)),
	},
	nutritionGoalVersions: {
		read: (db: Db, u: string) =>
			db
				.query("nutritionGoalVersions")
				.withIndex("by_user", (q) => q.eq("userId", u)),
	},
	nutritionGoalPreferences: {
		preference: true,
		read: (db: Db, u: string) =>
			db
				.query("nutritionGoalPreferences")
				.withIndex("by_user", (q) => q.eq("userId", u)),
	},
	nutritionLibraryRecords: {
		read: (db: Db, u: string) =>
			db
				.query("nutritionLibraryRecords")
				.withIndex("by_user_and_record", (q) => q.eq("userId", u)),
	},
	nutritionLibraryOperationReceipts: {
		export: false,
		read: (db: Db, u: string) =>
			db
				.query("nutritionLibraryOperationReceipts")
				.withIndex("by_user_and_operation", (q) => q.eq("userId", u)),
	},
	nutritionCaptureDrafts: {
		read: (db: Db, u: string) =>
			db
				.query("nutritionCaptureDrafts")
				.withIndex("by_user_and_record", (q) => q.eq("userId", u)),
	},
	nutritionCaptureDraftCounts: {
		export: false,
		read: (db: Db, u: string) =>
			db
				.query("nutritionCaptureDraftCounts")
				.withIndex("by_user_and_date", (q) => q.eq("userId", u)),
	},
	nutritionCaptureDraftReceipts: {
		export: false,
		read: (db: Db, u: string) =>
			db
				.query("nutritionCaptureDraftReceipts")
				.withIndex("by_user_and_operation", (q) => q.eq("userId", u)),
	},
	nutritionAiUsage: {
		export: false,
		read: (db: Db, u: string) =>
			db
				.query("nutritionAiUsage")
				.withIndex("by_user_and_day", (q) => q.eq("userId", u)),
	},
	personalMeasures: {
		read: (db: Db, u: string) =>
			db
				.query("personalMeasures")
				.withIndex("by_user_and_order", (q) => q.eq("userId", u)),
	},
	supplementaryServings: {
		read: (db: Db, u: string) =>
			db
				.query("supplementaryServings")
				.withIndex("by_userId_and_foodId", (q) => q.eq("userId", u)),
	},
} as const;

type Source = {
	export?: false;
	preference?: true;
	read: (db: Db, userId: string) => Query<GenericTableInfo>;
};
type PersonalTable = keyof typeof sources;
const all: Record<PersonalTable, Source> = sources;

/**
 * Hosted events other accounts take part in. Account deletion removes them
 * with `deleteHostedWorkoutData` (`lib/hosted.ts`); a test-data reset is
 * refused instead (`personalDataBlocker`).
 */
type SharedTable =
	"hostedWorkouts" | "hostedWorkoutParticipants" | "hostedWorkoutSubmissions";
/** Tables that hold no account data. */
type SystemTable = "exerciseMigrations";
/**
 * Mirrors of the AppElent login (Clerk), not Foundry data: Delete Foundry data
 * only keeps them because the login stays; `purgeDeletedUser` drops them with
 * the login.
 */
type LoginTable = "appleSignInLinks";
/** A new table must be placed, so deletion cannot miss it. */
type UnplacedTable = Exclude<
	TableNames,
	PersonalTable | SharedTable | SystemTable | LoginTable
>;
true satisfies [UnplacedTable] extends [never] ? true : never;

export type ExportTable = {
	[K in PersonalTable]: (typeof sources)[K] extends { export: false }
		? never
		: K;
}[PersonalTable];
export const exportTables = (Object.keys(all) as PersonalTable[]).filter(
	(table): table is ExportTable => all[table].export !== false,
);

export function readPersonalTable(db: Db, table: ExportTable, userId: string) {
	return all[table].read(db, userId);
}

export type ExportCursor = { table: string; cursor: string | null } | null;

/** Rows per export page; bounded so a page stays within one query's limits. */
export const EXPORT_PAGE_SIZE = 200;

/**
 * One bounded page of the account export, walking `exportTables` in order:
 * the cursor names the table and its Convex cursor. Shared by the in-app
 * export (`exportData.personalPage`) and the account portal.
 */
export async function readExportStep(
	db: Db,
	userId: string,
	cursor: ExportCursor,
) {
	const index = cursor ? exportTables.indexOf(cursor.table as ExportTable) : 0;
	if (index < 0) throw appError("invalid", "cursor");
	const table = exportTables[index];
	const page = await readPersonalTable(db, table, userId).paginate({
		cursor: cursor?.cursor ?? null,
		numItems: EXPORT_PAGE_SIZE,
	});
	const following = exportTables[index + 1];
	const next: ExportCursor = !page.isDone
		? { table, cursor: page.continueCursor }
		: following
			? { table: following, cursor: null }
			: null;
	return { table, rows: page.page, next };
}

const PERSONAL_DATA_BLOCKERS = [
	"activeActivity",
	"hostedWorkout",
] as const satisfies readonly AppErrorCode[];
type PersonalDataBlocker = (typeof PERSONAL_DATA_BLOCKERS)[number];

export const personalDataBlockerValidator = v.union(
	literals(PERSONAL_DATA_BLOCKERS),
	v.null(),
);

const ACCOUNT_DELETION_BLOCKERS = [
	"activeActivity",
] as const satisfies readonly PersonalDataBlocker[];
type AccountDeletionBlocker = (typeof ACCOUNT_DELETION_BLOCKERS)[number];

export const accountDeletionBlockerCode = literals(ACCOUNT_DELETION_BLOCKERS);
export const accountDeletionBlockerValidator = v.union(
	accountDeletionBlockerCode,
	v.null(),
);

function runningActivity(ctx: QueryCtx | MutationCtx, userId: string) {
	return ctx.db
		.query("workoutSessions")
		.withIndex("by_user_status", (q) =>
			q.eq("userId", userId).eq("status", "active"),
		)
		.first();
}

/**
 * Why deleting the account's data in the app is unsafe: only a running
 * Activity, which would be lost mid-session. Hosted Workouts are deleted with
 * the account (`deleteHostedWorkoutData`) instead of blocking it.
 */
export async function accountDeletionBlocker(
	ctx: QueryCtx | MutationCtx,
	userId: string,
): Promise<AccountDeletionBlocker | null> {
	return (await runningActivity(ctx, userId)) ? "activeActivity" : null;
}

/**
 * Why a test-data reset is unsafe: a running Activity, or Hosted Workouts,
 * which a reset would break for other accounts instead of deleting them.
 */
export async function personalDataBlocker(
	ctx: QueryCtx | MutationCtx,
	userId: string,
): Promise<PersonalDataBlocker | null> {
	if (await runningActivity(ctx, userId)) return "activeActivity";
	const host = await ctx.db
		.query("hostedWorkouts")
		.withIndex("by_host", (q) => q.eq("hostUserId", userId))
		.first();
	const participant = await ctx.db
		.query("hostedWorkoutParticipants")
		.withIndex("by_user", (q) => q.eq("userId", userId))
		.first();
	return host || participant ? "hostedWorkout" : null;
}

/**
 * Deletes at most `budget` personal rows (and their stored files). Returns
 * whether the account is now empty; callers repeat until it is, or throw to
 * roll back when the reset must be one transaction.
 */
export async function deletePersonalData(
	ctx: MutationCtx,
	userId: string,
	{ budget, keepPreferences }: { budget: number; keepPreferences: boolean },
) {
	let remaining = budget;
	for (const source of Object.values(all)) {
		if (keepPreferences && source.preference) continue;
		const rows = await source.read(ctx.db, userId).take(remaining + 1);
		const overflow = rows.length > remaining;
		for (const row of overflow ? rows.slice(0, remaining) : rows) {
			if ("storageId" in row)
				await ctx.storage.delete(row.storageId as Id<"_storage">);
			await ctx.db.delete(row._id as Id<PersonalTable>);
		}
		if (overflow) return false;
		remaining -= rows.length;
	}
	return true;
}
