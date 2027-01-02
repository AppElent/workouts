import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireSubject, testDataAllowed } from "./lib/auth";
import { rejectConnectedApps } from "./lib/connectedApps";
import { appError } from "./lib/errors";
import { clearTestData, loadTestData } from "./lib/testDataBaseline";

/**
 * In-app test data (docs/contracts/test-data.md): only accounts on
 * TEST_DATA_EMAILS see the section, production included. Load and Clear touch
 * only rows marked as test data, never the account's real records.
 */
export const availability = query({
	args: {},
	returns: v.object({ available: v.boolean() }),
	handler: async (ctx) => ({ available: await testDataAllowed(ctx) }),
});

/** The public mutations' shared checks, in the order a caller can fix them. */
async function allowedCaller(
	ctx: Parameters<typeof testDataAllowed>[0],
	expectedSubject: string,
) {
	await rejectConnectedApps(ctx);
	const userId = await requireSubject(ctx, expectedSubject);
	if (!(await testDataAllowed(ctx))) throw appError("unavailable");
	return userId;
}

/** The library records a call changed, for devices that cache the library. */
const changed = v.object({ libraryIds: v.array(v.string()) });

/** Replaces earlier test data with a fresh baseline ending `today`. */
export const load = mutation({
	args: { expectedSubject: v.string(), today: v.string() },
	returns: changed,
	handler: async (ctx, args) => {
		const userId = await allowedCaller(ctx, args.expectedSubject);
		return { libraryIds: await loadTestData(ctx, userId, args.today) };
	},
});

/** Removes the caller's test data; real records stay. */
export const clear = mutation({
	args: { expectedSubject: v.string() },
	returns: changed,
	handler: async (ctx, args) => {
		const userId = await allowedCaller(ctx, args.expectedSubject);
		return { libraryIds: await clearTestData(ctx, userId) };
	},
});

/**
 * Installed builds from before `load` and `clear` still call this, then wipe
 * every store on the device. On an account with real data that wipe would
 * lose unsynced work, so it always refuses; those builds show their error.
 */
export const reset = mutation({
	args: {
		mode: v.union(v.literal("load"), v.literal("clear")),
		expectedSubject: v.string(),
		today: v.string(),
	},
	returns: v.null(),
	handler: async () => {
		throw appError("unavailable");
	},
});
