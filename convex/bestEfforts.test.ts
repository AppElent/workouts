/// <reference types="vite/client" />

import migrationsTest from "@convex-dev/migrations/test";
import { bestEffortRank, type EnduranceSport } from "@foundry/core";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

const DAY = 86_400_000;
const start = 1_780_000_000_000;

afterEach(() => vi.useRealTimers());

function setup() {
	const t = convexTest(schema, modules);
	migrationsTest.register(t);
	return { t, alice: t.withIdentity({ subject: "alice" }) };
}

type T = ReturnType<typeof setup>["t"];

/** Inserts Activities directly, as rows from before or after APP-1860. */
async function insert(
	t: T,
	rows: {
		sport: EnduranceSport;
		day: number;
		distanceMeters: number;
		durationSeconds: number;
	}[],
	{ ranked }: { ranked: boolean },
) {
	return t.run(async (ctx) => {
		const ids: Id<"activities">[] = [];
		for (const [index, row] of rows.entries()) {
			const occurredAt = start + row.day * DAY;
			const activityId = await ctx.db.insert("activities", {
				userId: "alice",
				clientEntryId: `row-${row.day}-${index}`,
				sport: row.sport,
				occurredAt,
				durationSeconds: row.durationSeconds,
				createdAt: 0,
				updatedAt: 0,
			});
			await ctx.db.insert("enduranceActivityDetails", {
				activityId,
				userId: "alice",
				distanceMeters: row.distanceMeters,
				...(ranked ? bestEffortRank({ ...row, occurredAt }) : {}),
			});
			ids.push(activityId);
		}
		return ids;
	});
}

const details = (t: T) =>
	t.run((ctx) => ctx.db.query("enduranceActivityDetails").collect());

describe("best efforts at any history length (APP-1860)", () => {
	it("find the oldest best among more than 4,000 activities", async () => {
		const { t, alice } = setup();
		const [oldRun, oldRide] = await insert(
			t,
			[
				{
					sport: "running",
					day: 0,
					distanceMeters: 10_000,
					durationSeconds: 2400,
				},
				{
					sport: "cycling",
					day: 0,
					distanceMeters: 150_000,
					durationSeconds: 21_600,
				},
			],
			{ ranked: true },
		);
		await insert(
			t,
			Array.from({ length: 4001 }, (_, index) => ({
				sport: index % 2 ? ("cycling" as const) : ("running" as const),
				day: 1 + index,
				distanceMeters: index % 2 ? 40_000 : 10_000,
				durationSeconds: index % 2 ? 6000 : 3000,
			})),
			{ ranked: true },
		);
		const found = await alice.query(api.enduranceActivities.bestEfforts, {});
		expect(found.map((effort) => [effort.kind, effort.id])).toEqual([
			["fastest5k", oldRun],
			["fastest10k", oldRun],
			["longestRide", oldRide],
		]);
	});

	it("give a tie to the earliest activity and need two qualifying", async () => {
		const { t, alice } = setup();
		const [, early] = await insert(
			t,
			[
				{
					sport: "cycling",
					day: 9,
					distanceMeters: 50_000,
					durationSeconds: 7000,
				},
				{
					sport: "cycling",
					day: 1,
					distanceMeters: 50_000,
					durationSeconds: 9000,
				},
				{
					sport: "cycling",
					day: 5,
					distanceMeters: 50_000,
					durationSeconds: 8000,
				},
				{
					sport: "running",
					day: 2,
					distanceMeters: 9000,
					durationSeconds: 2000,
				},
			],
			{ ranked: true },
		);
		expect(await alice.query(api.enduranceActivities.bestEfforts, {})).toEqual([
			{
				kind: "longestRide",
				id: early,
				occurredAt: start + DAY,
				distanceMeters: 50_000,
				durationSeconds: 9000,
			},
		]);
	});

	it("are ranked by create, update and the Apple Health import", async () => {
		const { t, alice } = setup();
		const id = await alice.mutation(api.enduranceActivities.create, {
			clientEntryId: "run",
			sport: "running",
			occurredAt: start,
			distanceMeters: 6000,
			durationSeconds: 1800,
		});
		await alice.mutation(api.healthImports.importItems, {
			items: [
				{
					kind: "workout",
					key: "workout:5D3C1B2A-9F8E-4D7C-8B6A-5E4F3D2C1B0A",
					sport: "cycling",
					occurredAt: start + DAY,
					durationSeconds: 3600,
					distanceMeters: 30_000,
				},
			],
		});
		expect(
			(await details(t)).map(
				({ sport, occurredAt, paceBandMeters, secondsPerKm }) => ({
					sport,
					occurredAt,
					paceBandMeters,
					secondsPerKm,
				}),
			),
		).toEqual([
			{
				sport: "running",
				occurredAt: start,
				paceBandMeters: 5000,
				secondsPerKm: 300,
			},
			{
				sport: "cycling",
				occurredAt: start + DAY,
				paceBandMeters: undefined,
				secondsPerKm: undefined,
			},
		]);

		await alice.mutation(api.enduranceActivities.update, {
			id,
			occurredAt: start + 2 * DAY,
			distanceMeters: 12_000,
			durationSeconds: 3000,
		});
		expect((await details(t))[0]).toMatchObject({
			occurredAt: start + 2 * DAY,
			paceBandMeters: 10_000,
			secondsPerKm: 250,
		});
	});

	it("read unranked rows until the backfill has run, which is idempotent", async () => {
		vi.useFakeTimers();
		const { t, alice } = setup();
		const [fast] = await insert(
			t,
			[
				{
					sport: "running",
					day: 0,
					distanceMeters: 5000,
					durationSeconds: 1400,
				},
				{
					sport: "running",
					day: 1,
					distanceMeters: 5000,
					durationSeconds: 1500,
				},
			],
			{ ranked: false },
		);
		await insert(
			t,
			[
				{
					sport: "running",
					day: 2,
					distanceMeters: 5000,
					durationSeconds: 1600,
				},
			],
			{ ranked: true },
		);
		const orphan = await t.run(async (ctx) => {
			const activityId = await ctx.db.insert("activities", {
				userId: "alice",
				clientEntryId: "gone",
				sport: "running",
				occurredAt: start,
				durationSeconds: 1,
				createdAt: 0,
				updatedAt: 0,
			});
			await ctx.db.delete(activityId);
			return ctx.db.insert("enduranceActivityDetails", {
				activityId,
				userId: "alice",
				distanceMeters: 5000,
			});
		});
		const before = await alice.query(api.enduranceActivities.bestEfforts, {});
		expect(before).toMatchObject([{ kind: "fastest5k", id: fast }]);

		await t.mutation(internal.migrations.runAll, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		const backfilled = await details(t);
		expect(backfilled.map((detail) => detail._id)).not.toContain(orphan);
		expect(backfilled).toHaveLength(3);
		expect(backfilled.every((detail) => detail.sport === "running")).toBe(true);
		expect(backfilled[0]).toMatchObject({
			occurredAt: start,
			paceBandMeters: 5000,
			secondsPerKm: 280,
		});
		expect(await t.query(internal.migrations.status, {})).toMatchObject([
			{ name: "migrations:backfillBestEffortRank", state: "success" },
		]);
		expect(await alice.query(api.enduranceActivities.bestEfforts, {})).toEqual(
			before,
		);

		await t.mutation(internal.migrations.backfillBestEffortRank, {
			cursor: null,
		});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await details(t)).toEqual(backfilled);
	});

	it("merge both run bands and give an equal pace to the earliest", async () => {
		const { t, alice } = setup();
		const kinds = async () =>
			(await alice.query(api.enduranceActivities.bestEfforts, {})).map(
				(effort) => [effort.kind, effort.id],
			);
		const [sixK] = await insert(
			t,
			[
				{
					sport: "running",
					day: 3,
					distanceMeters: 6000,
					durationSeconds: 1440,
				},
				{
					sport: "running",
					day: 4,
					distanceMeters: 10_000,
					durationSeconds: 3000,
				},
			],
			{ ranked: true },
		);
		// One qualifying run per band is enough for fastest5k, not fastest10k.
		expect(await kinds()).toEqual([["fastest5k", sixK]]);

		const [, earlyTen] = await insert(
			t,
			[
				{
					sport: "running",
					day: 6,
					distanceMeters: 12_000,
					durationSeconds: 3000,
				},
				{
					sport: "running",
					day: 1,
					distanceMeters: 10_000,
					durationSeconds: 2500,
				},
				{
					sport: "running",
					day: 2,
					distanceMeters: 10_000,
					durationSeconds: 2900,
				},
			],
			{ ranked: true },
		);
		// The 6 km run (240 s/km) still wins 5k over three 10k-band runs; the
		// 12 km and 10 km runs share 250 s/km and the earlier one wins 10k.
		expect(await kinds()).toEqual([
			["fastest5k", sixK],
			["fastest10k", earlyTen],
		]);
	});
});
