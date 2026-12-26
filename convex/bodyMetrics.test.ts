/// <reference types="vite/client" />

import migrations from "@convex-dev/migrations/test";
import { canonicalJson } from "@foundry/core";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

describe("body metrics", () => {
	it("needs a signed-in caller", async () => {
		const t = convexTest(schema, modules);
		await expect(t.query(api.bodyMetrics.list, {})).rejects.toMatchObject({
			data: { code: "unauthenticated" },
		});
		await expect(t.query(api.bodyMetrics.latest, {})).rejects.toMatchObject({
			data: { code: "unauthenticated" },
		});
	});

	it("returns sparse and complete entries in their stored shape", async () => {
		const athlete = convexTest(schema, modules).withIdentity({
			subject: "alice",
		});
		expect(await athlete.query(api.bodyMetrics.latest, {})).toBeNull();
		const sparse = await athlete.mutation(api.bodyMetrics.add, {
			date: 1,
			weight: 80,
			unit: "kg",
		});
		const full = await athlete.mutation(api.bodyMetrics.add, {
			date: 2,
			weight: 79.5,
			unit: "kg",
			bodyFatPct: 18,
			measurements: { chest: 100, waist: 82, arms: 36, thighs: 58 },
			notes: "Morning",
		});
		const partial = await athlete.mutation(api.bodyMetrics.add, {
			date: 3,
			unit: "lbs",
			measurements: { waist: 81 },
		});
		const list = await athlete.query(api.bodyMetrics.list, {});
		expect(list.map((entry) => entry._id)).toEqual([partial, full, sparse]);
		expect(list[2]).toEqual({
			_id: sparse,
			_creationTime: expect.any(Number),
			userId: "alice",
			date: 1,
			weight: 80,
			unit: "kg",
		});
		expect(list[1]).toMatchObject({
			bodyFatPct: 18,
			measurements: { chest: 100, waist: 82, arms: 36, thighs: 58 },
			notes: "Morning",
		});
		expect(await athlete.query(api.bodyMetrics.latest, {})).toEqual(list[0]);
		expect(
			await athlete.mutation(api.bodyMetrics.remove, { id: partial }),
		).toBeNull();
		expect(await athlete.query(api.bodyMetrics.latest, {})).toEqual(list[1]);
	});

	it("does not remove another athlete's entry", async () => {
		const t = convexTest(schema, modules);
		const id = await t
			.withIdentity({ subject: "alice" })
			.mutation(api.bodyMetrics.add, { weight: 80, unit: "kg" });
		await expect(
			t.withIdentity({ subject: "bob" }).mutation(api.bodyMetrics.remove, {
				id,
			}),
		).rejects.toThrow();
		await expect(t.mutation(api.bodyMetrics.remove, { id })).rejects.toThrow();
	});
});

it("backfills existing weights once and removes the derived row with its measurement", async () => {
	const t = convexTest(schema, modules);
	const id = await t.run((ctx) =>
		ctx.db.insert("bodyMetrics", {
			userId: "alice",
			unit: "kg",
			weight: 77,
			bodyFatPct: 18,
			date: 1,
			notes: "original",
		}),
	);
	const read = () => t.run((ctx) => ctx.db.query("bodyWeights").take(2));
	expect(await read()).toEqual([]);
	const backfill = () =>
		t.mutation(internal.migrations.backfillBodyReadings, {
			cursor: null,
			dryRun: false,
			oneBatchOnly: true,
		});
	await backfill();
	const readFat = () => t.run((ctx) => ctx.db.query("bodyFatReadings").take(2));
	const fat = await readFat();
	expect(fat).toEqual([
		expect.objectContaining({ metricId: id, bodyFatPct: 18 }),
	]);
	const weights = await read();
	expect(weights).toEqual([
		expect.objectContaining({ metricId: id, weight: 77 }),
	]);
	expect(weights[0]).not.toHaveProperty("notes");
	await backfill();
	expect(await read()).toEqual(weights);
	expect(await readFat()).toEqual(fat);
	await t
		.withIdentity({ subject: "alice" })
		.mutation(api.bodyMetrics.remove, { id });
	expect(await read()).toEqual([]);
	expect(await readFat()).toEqual([]);
});

it("keeps older readings visible behind 5,001 nonweights and over 2 MiB of legacy notes during backfill", async () => {
	const t = convexTest({ schema, modules, transactionLimits: true });
	const alice = t.withIdentity({ subject: "alice" });
	const base = { userId: "alice", unit: "kg" as const };
	const original = await t.run((ctx) =>
		ctx.db.insert("bodyMetrics", {
			...base,
			date: 2,
			weight: 77,
			bodyFatPct: 18,
		}),
	);
	for (let start = 0; start < 5001; start += 1000) {
		await t.run(async (ctx) => {
			for (let i = start; i < Math.min(start + 1000, 5001); i++) {
				await ctx.db.insert("bodyMetrics", {
					...base,
					date: i + 3,
					measurements: { waist: 80 },
					notes: i < 5 ? "x".repeat(500000) : undefined,
				});
			}
		});
	}
	const backdated = await alice.mutation(api.bodyMetrics.add, {
		date: 1,
		weight: 80,
		bodyFatPct: 19,
		unit: "kg",
	});
	await t.mutation(internal.migrations.backfillBodyReadings, {
		cursor: null,
		dryRun: false,
		oneBatchOnly: true,
	});
	const rows = await alice.query(api.bodyMetrics.list, {});
	expect(rows.find((r) => r.weight !== undefined)?._id).toBe(original);
	expect(rows.find((r) => r.bodyFatPct !== undefined)?._id).toBe(original);
	expect(rows[5000].notes?.length).toBe(500000);
	for (const table of ["bodyWeights", "bodyFatReadings"] as const) {
		expect(await t.run((ctx) => ctx.db.query(table).collect())).toEqual([
			expect.objectContaining({ metricId: backdated, date: 1 }),
		]);
	}
});

it("runs the deploy series without rewriting legacy notes and bounds new notes", async () => {
	const t = convexTest(schema, modules);
	migrations.register(t);
	const alice = t.withIdentity({ subject: "alice" });
	const args = { weight: 78, unit: "kg" as const, notes: "a".repeat(16385) };
	const id = await t.run((ctx) =>
		ctx.db.insert("bodyMetrics", { ...args, userId: "alice", date: 1 }),
	);
	const before = await t.run((ctx) => ctx.db.get(id));
	// A connected app can retry an acknowledged write from before the limit.
	const operationId = "legacy-note";
	await t.run((ctx) =>
		ctx.db.insert("operationReceipts", {
			userId: "alice",
			operationId,
			kind: "bodyMetric",
			payload: canonicalJson({ kind: "bodyMetric", payload: args }),
			resultId: id,
		}),
	);
	expect(
		await alice.mutation(api.bodyMetrics.add, { ...args, operationId }),
	).toBe(id);
	await expect(alice.mutation(api.bodyMetrics.add, args)).rejects.toMatchObject(
		{ data: { code: "invalid" } },
	);
	await alice.mutation(api.bodyMetrics.add, {
		...args,
		notes: args.notes.slice(1),
	});
	await t.mutation(internal.migrations.runAll, {});
	expect((await t.query(internal.migrations.status, {}))[0].isDone).toBe(true);
	expect(await t.run((ctx) => ctx.db.get(id))).toEqual(before);
	expect(
		await t.run((ctx) => ctx.db.query("bodyWeights").collect()),
	).toHaveLength(2);
});
