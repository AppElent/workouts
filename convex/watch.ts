/**
 * Pairing an Apple Watch (APP-1179, `docs/contracts/watch-api.md`).
 *
 * The phone asks for a key and hands it to the watch; the watch then calls
 * `/watch/v1/*` with it, on its own (`lib/watchHttp.ts`). The key is returned
 * once and only its hash is kept. None of the public functions takes a user
 * id, each touches only the caller's own watches, and connected apps (MCP)
 * can call none of them.
 */
import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "./_generated/server";
import { getOptionalUserId, requireUserId } from "./lib/auth";
import { rejectConnectedApps } from "./lib/connectedApps";
import { appError } from "./lib/errors";
import { hashWatchKey, newWatchKey } from "./lib/watchKeys";
import { watchLimits } from "./lib/watchRateLimits";

/** Watches one person may pair; the least recently seen goes first. */
export const MAX_WATCHES = 10;

/** `lastSeenAt` moves at most this often: most calls write no row. */
export const LAST_SEEN_STEP_MS = 60 * 60 * 1000;

/** The phone's own id for this pairing: a UUID, or anything as short and plain. */
const INSTALL_ID = /^[A-Za-z0-9-]{8,64}$/;

/** A Clerk session id. */
const SESSION_ID = /^sess_[A-Za-z0-9]{1,64}$/;

// -- The phone ----------------------------------------------------------------

/**
 * Pair a watch: a new key for it, in place of the one this `installId` had.
 * `sessionId` is the Clerk session this phone is signed in with; the watch is
 * signed out with it. Convex's token does not carry it, so the phone says; it
 * only ever labels the caller's own row.
 */
export const pair = mutation({
	args: { installId: v.string(), sessionId: v.string() },
	returns: v.object({
		deviceId: v.id("watchDevices"),
		/** Shown to no one and stored nowhere: this is the only time. */
		key: v.string(),
		/** Where the watch calls: this deployment's `.convex.site` origin. */
		siteUrl: v.string(),
	}),
	handler: async (ctx, { installId, sessionId }) => {
		await rejectConnectedApps(ctx);
		const userId = await requireUserId(ctx);
		if (!INSTALL_ID.test(installId)) throw appError("invalid", "installId");
		if (!SESSION_ID.test(sessionId)) throw appError("invalid", "sessionId");
		const { ok } = await watchLimits.limit(ctx, "watchPairings", {
			key: userId,
		});
		if (!ok)
			throw new ConvexError({
				code: "limit",
				message: "Too many watch pairings; try again later.",
			});

		const before = await ctx.db
			.query("watchDevices")
			.withIndex("by_user_and_install", (q) =>
				q.eq("userId", userId).eq("installId", installId),
			)
			.collect();
		for (const device of before) await ctx.db.delete(device._id);
		const key = newWatchKey();
		const deviceId = await ctx.db.insert("watchDevices", {
			userId,
			keyHash: await hashWatchKey(key),
			installId,
			sessionId,
			createdAt: Date.now(),
		});

		const others = (await watchesOf(ctx, userId)).filter(
			(device) => device._id !== deviceId,
		);
		const oldestFirst = others.sort((a, b) => seenAt(a) - seenAt(b));
		for (const device of oldestFirst.slice(
			0,
			Math.max(0, oldestFirst.length - (MAX_WATCHES - 1)),
		))
			await ctx.db.delete(device._id);

		return { deviceId, key, siteUrl: process.env.CONVEX_SITE_URL ?? "" };
	},
});

/** The caller's paired watches, newest first, without anything secret. */
export const devices = query({
	args: {},
	returns: v.array(
		v.object({
			deviceId: v.id("watchDevices"),
			installId: v.string(),
			createdAt: v.number(),
			lastSeenAt: v.union(v.number(), v.null()),
		}),
	),
	handler: async (ctx) => {
		await rejectConnectedApps(ctx);
		const userId = await getOptionalUserId(ctx);
		if (!userId) return [];
		return (await watchesOf(ctx, userId))
			.sort((a, b) => b.createdAt - a.createdAt)
			.map((device) => ({
				deviceId: device._id,
				installId: device.installId,
				createdAt: device.createdAt,
				lastSeenAt: device.lastSeenAt ?? null,
			}));
	},
});

/**
 * Take a watch's key back. One that is already gone, and somebody else's, are
 * one answer, so an id says nothing.
 */
export const revoke = mutation({
	args: { deviceId: v.id("watchDevices") },
	returns: v.null(),
	handler: async (ctx, { deviceId }) => {
		await rejectConnectedApps(ctx);
		const userId = await requireUserId(ctx);
		const device = await ctx.db.get(deviceId);
		if (device?.userId === userId) await ctx.db.delete(deviceId);
		return null;
	},
});

/**
 * Sign out on this phone: the watches it paired lose their keys. Called before
 * Clerk ends the session; one that never gets here is caught by Clerk's
 * session webhook (`forgetSessionOf`).
 */
export const forgetSession = mutation({
	args: { sessionId: v.string() },
	returns: v.null(),
	handler: async (ctx, { sessionId }) => {
		await rejectConnectedApps(ctx);
		const userId = await requireUserId(ctx);
		await forget(ctx, userId, sessionId);
		return null;
	},
});

/** Clerk ended a session: the watches it paired lose their keys. */
export const forgetSessionOf = internalMutation({
	args: { userId: v.string(), sessionId: v.string() },
	returns: v.null(),
	handler: async (ctx, { userId, sessionId }) => {
		await forget(ctx, userId, sessionId);
		return null;
	},
});

async function forget(ctx: MutationCtx, userId: string, sessionId: string) {
	for (const device of await watchesOf(ctx, userId))
		if (device.sessionId === sessionId) await ctx.db.delete(device._id);
}

// -- The routes ---------------------------------------------------------------

/** The watch a key hash stands for, read again in every transaction. */
export async function resolveWatch(
	ctx: QueryCtx,
	keyHash: string,
): Promise<Doc<"watchDevices"> | null> {
	return await ctx.db
		.query("watchDevices")
		.withIndex("by_key_hash", (q) => q.eq("keyHash", keyHash))
		.unique();
}

/**
 * Let one request in, or say why not: the key, then the rate limit. Nothing
 * is counted against a watch whose key does not stand.
 */
export const admit = internalMutation({
	args: {
		keyHash: v.string(),
		/** How many changes it carries; absent on a read. */
		changes: v.optional(v.number()),
	},
	returns: v.union(
		v.object({ ok: v.literal(true) }),
		v.object({ ok: v.literal(false), reason: v.literal("not-signed-in") }),
		v.object({
			ok: v.literal(false),
			reason: v.literal("rate-limited"),
			retryAfterMs: v.number(),
		}),
	),
	handler: async (ctx, { keyHash, changes }) => {
		const device = await resolveWatch(ctx, keyHash);
		if (!device)
			return { ok: false as const, reason: "not-signed-in" as const };
		const requests = await watchLimits.limit(ctx, "watchRequests", {
			key: device._id,
		});
		if (!requests.ok)
			return {
				ok: false as const,
				reason: "rate-limited" as const,
				retryAfterMs: requests.retryAfter,
			};
		if (changes !== undefined && changes > 0) {
			const limited = await watchLimits.limit(ctx, "watchChanges", {
				key: device._id,
				count: changes,
			});
			if (!limited.ok)
				return {
					ok: false as const,
					reason: "rate-limited" as const,
					retryAfterMs: limited.retryAfter,
				};
		}
		const now = Date.now();
		if (now - (device.lastSeenAt ?? 0) >= LAST_SEEN_STEP_MS)
			await ctx.db.patch(device._id, { lastSeenAt: now });
		return { ok: true as const };
	},
});

function seenAt(device: { createdAt: number; lastSeenAt?: number }): number {
	return Math.max(device.createdAt, device.lastSeenAt ?? 0);
}

async function watchesOf(ctx: QueryCtx, userId: string) {
	return await ctx.db
		.query("watchDevices")
		.withIndex("by_user", (q) => q.eq("userId", userId))
		.collect();
}
