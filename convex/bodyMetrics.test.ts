/// <reference types="vite/client" />
import migrations from "@convex-dev/migrations/test";
import { canonicalJson } from "@foundry/core";
import type { FunctionReturnType } from "convex/server";

import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import { insertMetric } from "./bodyMetrics";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

async function migratedAccount() {
	const t = convexTest({ schema, modules, transactionLimits: true });
	migrations.register(t);
	await t.mutation(internal.migrations.runAll, {});
	expect((await t.query(internal.migrations.status, {}))[0].isDone).toBe(true);
	return t;
}

describe("body metrics", () => {
	it("needs a signed-in caller", async () => {
		const t = convexTest(schema, modules);
		await expect(
			t.query(api.bodyMetrics.history, { utcOffsetMinutes: 0, cursor: null }),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
		await expect(
			t.query(api.bodyMetrics.weights, { utcOffsetMinutes: 0 }),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
		await expect(
			t.query(api.bodyMetrics.latestBodyFat, {}),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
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

it("opens 32,001 tied measurements and crosses a page boundary without repeats", async () => {
	const t = await migratedAccount();
	const alice = t.withIdentity({ subject: "alice" });
	const ids = [];
	for (let batch = 0; batch < 9; batch++) {
		const count = batch === 8 ? 1 : 4000;
		ids.push(
			...(await t.run(async (ctx) => {
				const inserted = [];
				for (let i = 0; i < count; i++)
					inserted.push(
						await ctx.db.insert("bodyMetrics", {
							userId: "alice",
							date: 1,
							bodyFatPct: 18,
							unit: "kg",
						}),
					);
				return inserted;
			})),
		);
	}
	expect(await alice.query(api.bodyMetrics.list, {})).toHaveLength(1000);
	const page = (cursor: string | null) =>
		alice.query(api.bodyMetrics.history, { utcOffsetMinutes: 0, cursor });
	const first = await page(null);
	const second = await page(first.continueCursor);
	expect([...first.page, ...second.page].map((row) => row._id)).toEqual(
		ids.reverse().slice(0, 100),
	);
	const overview = () =>
		alice.query(api.progress.overview, {
			today: "2026-11-17",
			utcOffsetMinutes: 0,
		});
	expect((await overview()).bodyWeight.latest).toBeNull();
	await alice.mutation(api.bodyMetrics.add, {
		date: 0,
		weight: 76,
		unit: "kg",
	});
	expect((await overview()).bodyWeight.latest?.weight).toBe(76);
	expect(
		await alice.query(api.bodyMetrics.weights, {
			utcOffsetMinutes: 0,
			latestOnly: true,
		}),
	).toEqual([{ weight: 76, date: 0, unit: "kg" }]);
	expect(
		(await alice.query(api.bodyMetrics.list, {})).find(
			(row) => row.weight !== undefined,
		)?.weight,
	).toBe(76);
});

it("pages over 16 MiB of notes and respects a manual weight across pages", async () => {
	const t = await migratedAccount();
	const alice = t.withIdentity({ subject: "alice" });
	const notes = "x".repeat(600000);
	const date = Date.UTC(2026, 10, 17);
	// This predates the note limit. Seed the stored measurement and index.
	await t.run((ctx) =>
		insertMetric(ctx, { userId: "alice", date, weight: 76, unit: "kg", notes }),
	);
	for (let i = 1; i <= 29; i++)
		await t.run((ctx) =>
			insertMetric(ctx, {
				userId: "alice",
				date: date + i,
				weight: 80,
				unit: "kg",
				source: "appleHealth",
				notes,
			}),
		);
	let cursor: string | null = null;
	const dates = [];
	for (let n = 0; n < 30; n++) {
		const result: FunctionReturnType<typeof api.bodyMetrics.history> =
			await alice.query(api.bodyMetrics.history, {
				cursor,
				utcOffsetMinutes: 0,
			});
		for (const row of result.page) {
			dates.push(row.date);
			expect(row.notes?.length).toBe(notes.length);
			if (row.source) expect(row.weightNotCounted).toBe(true);
		}
		if (result.isDone) break;
		cursor = result.continueCursor;
	}
	expect(dates).toEqual(Array.from({ length: 30 }, (_, i) => date + 29 - i));
	expect((await alice.query(api.bodyMetrics.latest, {}))?.weight).toBe(76);
	const legacy = await alice.query(api.bodyMetrics.list, {});
	expect(legacy.length).toBeLessThan(30);
	expect(legacy.find((row) => !row.weightNotCounted)?.weight).toBe(76);
	for (const latestOnly of [true, false])
		expect(
			await alice.query(api.bodyMetrics.weights, {
				utcOffsetMinutes: 0,
				latestOnly,
			}),
		).toEqual([{ weight: 76, date, unit: "kg" }]);
	expect(
		(
			await alice.query(api.progress.overview, {
				today: "2026-11-17",
				utcOffsetMinutes: 0,
			})
		).bodyWeight.latest?.weight,
	).toBe(76);
});

it.each([
	{ count: 1001, notes: undefined },
	{ count: 6, notes: "x".repeat(500000) },
])(
	"keeps the most recent body fat behind $count weight-only entries",
	async ({ count, notes }) => {
		const t = await migratedAccount();
		const alice = t.withIdentity({ subject: "alice" });
		const bob = t.withIdentity({ subject: "bob" });
		const log = (bodyFatPct: number) =>
			alice.mutation(api.bodyMetrics.add, { date: 1, bodyFatPct, unit: "kg" });
		await log(19);
		const latest = await log(18);
		await t.run(async (ctx) => {
			for (let i = 0; i < count; i++)
				await ctx.db.insert("bodyMetrics", {
					userId: "alice",
					unit: "kg",
					weight: 80,
					date: 2 + i,
					notes,
				});
		});
		const fat = () => alice.query(api.bodyMetrics.latestBodyFat, {});
		expect(await fat()).toBe(18);
		expect(await bob.query(api.bodyMetrics.latestBodyFat, {})).toBeNull();
		const list = await alice.query(api.bodyMetrics.list, {});
		expect(list.length).toBeLessThan(count + 2);
		expect(
			list.filter((row) => row.bodyFatPct !== undefined).map((row) => row._id),
		).toEqual([latest]);
		await alice.mutation(api.bodyMetrics.remove, { id: latest });
		expect(await fat()).toBe(19);
	},
);

it("keeps originals authoritative during a partial backfill and switches on completion", async () => {
	const t = convexTest({ schema, modules, transactionLimits: true });
	migrations.register(t);
	const alice = t.withIdentity({ subject: "alice" });
	const date = Date.UTC(2026, 10, 17);
	await t.run(async (ctx) => {
		await ctx.db.insert("bodyMetrics", {
			userId: "alice",
			unit: "kg",
			weight: 77,
			bodyFatPct: 18,
			date,
		});
		await insertMetric(ctx, {
			userId: "alice",
			unit: "kg",
			weight: 79,
			date: date + 1,
			source: "appleHealth",
		});
	});
	await alice.mutation(api.bodyMetrics.add, {
		date: date - 86400000,
		weight: 81,
		bodyFatPct: 20,
		unit: "kg",
	});
	const check = async () => {
		const weights = await alice.query(api.bodyMetrics.weights, {
			utcOffsetMinutes: 0,
		});
		expect(weights.map((w) => w.weight)).toEqual([77, 81]);
		expect(await alice.query(api.bodyMetrics.latestBodyFat, {})).toBe(18);
		const overview = await alice.query(api.progress.overview, {
			today: "2026-11-17",
			utcOffsetMinutes: 0,
		});
		expect(overview.bodyWeight.latest?.weight).toBe(77);
	};
	await check();
	await t.mutation(internal.migrations.runAll, {});
	expect((await t.query(internal.migrations.status, {}))[0].isDone).toBe(true);
	await check();
});

it("returns a combined reading once without hiding newer body fat", async () => {
	const t = await migratedAccount();
	const alice = t.withIdentity({ subject: "alice" });
	const combined = await alice.mutation(api.bodyMetrics.add, {
		unit: "kg",
		weight: 80,
		bodyFatPct: 20,
		date: 1,
	});
	await t.run(async (ctx) => {
		for (let i = 0; i < 1000; i++)
			await ctx.db.insert("bodyMetrics", {
				userId: "alice",
				unit: "kg",
				measurements: { waist: 83 },
				date: 3 + i,
			});
	});
	const extras = async () =>
		(await alice.query(api.bodyMetrics.list, {}))
			.slice(1000)
			.map((row) => row._id);
	expect(await extras()).toEqual([combined]);
	const newer = await alice.mutation(api.bodyMetrics.add, {
		unit: "kg",
		bodyFatPct: 18,
		date: 2,
	});
	expect(await extras()).toEqual([newer, combined]);
});

it("keeps older readings visible behind 5,001 nonweights and over 2 MiB of legacy notes during backfill", async () => {
	const t = convexTest({ schema, modules, transactionLimits: true });
	migrations.register(t);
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
