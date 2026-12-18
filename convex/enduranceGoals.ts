import { isValidWeeklyGoalMeters } from "@foundry/core";
import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { requireUserId } from "./lib/auth";
import { appError } from "./lib/errors";
import { enduranceSport as sport } from "./lib/validators";

/** The account's weekly distance goals, at most one per sport (APP-1816). */
export const list = query({
	args: {},
	returns: v.object({
		running: v.union(v.number(), v.null()),
		cycling: v.union(v.number(), v.null()),
	}),
	handler: async (ctx) => {
		const userId = await requireUserId(ctx);
		const rows = await ctx.db
			.query("enduranceGoals")
			.withIndex("by_user_sport", (q) => q.eq("userId", userId))
			.take(2);
		const goal = (wanted: string) =>
			rows.find((row) => row.sport === wanted)?.weeklyDistanceMeters ?? null;
		return { running: goal("running"), cycling: goal("cycling") };
	},
});

async function existing(
	ctx: MutationCtx,
	userId: string,
	wanted: "running" | "cycling",
) {
	return ctx.db
		.query("enduranceGoals")
		.withIndex("by_user_sport", (q) =>
			q.eq("userId", userId).eq("sport", wanted),
		)
		.unique();
}

/** Sets the goal for a sport: whole kilometres from 1 to 1000. */
export const set = mutation({
	args: { sport, weeklyDistanceMeters: v.number() },
	returns: v.null(),
	handler: async (ctx, args) => {
		const userId = await requireUserId(ctx);
		if (!isValidWeeklyGoalMeters(args.weeklyDistanceMeters))
			throw appError("invalid", "weeklyDistanceMeters");
		const row = await existing(ctx, userId, args.sport);
		if (row)
			await ctx.db.patch(row._id, {
				weeklyDistanceMeters: args.weeklyDistanceMeters,
			});
		else await ctx.db.insert("enduranceGoals", { userId, ...args });
		return null;
	},
});

export const remove = mutation({
	args: { sport },
	returns: v.null(),
	handler: async (ctx, args) => {
		const userId = await requireUserId(ctx);
		const row = await existing(ctx, userId, args.sport);
		if (row) await ctx.db.delete(row._id);
		return null;
	},
});
