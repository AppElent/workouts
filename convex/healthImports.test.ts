/// <reference types="vite/client" />

import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { deletePersonalData, exportTables } from "./lib/personalData";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

const UUID = "5D3C1B2A-9F8E-4D7C-8B6A-5E4F3D2C1B0A";
const OTHER = "6E4D2C3B-0A9F-4E8D-9C7B-6F5E4D3C2B1A";
const run = (uuid = UUID) => ({
	kind: "workout" as const,
	key: `workout:${uuid}`,
	sport: "running" as const,
	occurredAt: Date.UTC(2026, 11, 14, 7, 12),
	durationSeconds: 1933,
	distanceMeters: 6400,
	environment: "outdoor" as const,
	averageHeartRate: 158,
	maxHeartRate: 176,
});
const weight = (day: string, weightKg: number) => ({
	kind: "weight" as const,
	key: `weight:${day}`,
	date: Date.parse(`${day}T06:30:00Z`),
	weightKg,
});

function athlete(subject = "alice") {
	return convexTest(schema, modules).withIdentity({ subject });
}

describe("Apple Health import", () => {
	it("needs a signed-in caller", async () => {
		const t = convexTest(schema, modules);
		await expect(
			t.mutation(api.healthImports.importItems, { items: [run()] }),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
		await expect(
			t.query(api.healthImports.seen, { keys: [] }),
		).rejects.toMatchObject({ data: { code: "unauthenticated" } });
	});

	it("saves a workout with its source and max heart rate, once", async () => {
		const t = athlete();
		expect(
			await t.mutation(api.healthImports.importItems, { items: [run()] }),
		).toEqual({ saved: 1, skipped: 0, failed: 0 });
		expect(
			await t.mutation(api.healthImports.importItems, { items: [run()] }),
		).toEqual({ saved: 0, skipped: 1, failed: 0 });
		const { items } = await t.query(api.activities.list, {});
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			source: "appleHealth",
			distanceMeters: 6400,
		});
		const detail = await t.query(api.enduranceActivities.get, {
			id: items[0]?.id as never,
		});
		expect(detail).toMatchObject({
			source: "appleHealth",
			maxHeartRate: 176,
			averageHeartRate: 158,
		});
		expect(
			await t.query(api.healthImports.seen, {
				keys: [`workout:${UUID}`, `workout:${OTHER}`],
			}),
		).toEqual([`workout:${UUID}`]);
	});

	it("keeps a deleted or unchecked item away", async () => {
		const t = athlete();
		await t.mutation(api.healthImports.importItems, {
			items: [run(), { kind: "skip", key: `workout:${OTHER}` }],
		});
		const { items } = await t.query(api.activities.list, {});
		await t.mutation(api.enduranceActivities.remove, {
			id: items[0]?.id as never,
		});
		expect(
			await t.mutation(api.healthImports.importItems, {
				items: [run(), run(OTHER)],
			}),
		).toEqual({ saved: 0, skipped: 2, failed: 0 });
		expect((await t.query(api.activities.list, {})).items).toEqual([]);
	});

	it("keeps an edit when the same workout is imported again", async () => {
		const t = athlete();
		await t.mutation(api.healthImports.importItems, { items: [run()] });
		const id = (await t.query(api.activities.list, {})).items[0]?.id as never;
		await t.mutation(api.enduranceActivities.update, {
			id,
			occurredAt: run().occurredAt,
			durationSeconds: 2000,
			distanceMeters: 6500,
			title: "Morning",
		});
		await t.mutation(api.healthImports.importItems, { items: [run()] });
		expect(await t.query(api.enduranceActivities.get, { id })).toMatchObject({
			distanceMeters: 6500,
			title: "Morning",
			maxHeartRate: 176,
			source: "appleHealth",
		});
	});

	it("counts items outside the limits as failed and does not remember them", async () => {
		const t = athlete();
		expect(
			await t.mutation(api.healthImports.importItems, {
				items: [
					{ ...run(), distanceMeters: 0 },
					weight("2026-12-15", 1200),
					{ ...run(OTHER), averageHeartRate: 150.5 },
				],
			}),
		).toEqual({ saved: 0, skipped: 0, failed: 3 });
		expect(
			await t.query(api.healthImports.seen, {
				keys: [`workout:${UUID}`, "weight:2026-12-15"],
			}),
		).toEqual([]);
	});

	it("fails a weight whose time is far from its key's day", async () => {
		const t = athlete();
		expect(
			await t.mutation(api.healthImports.importItems, {
				items: [
					{ ...weight("2026-12-15", 81), key: "weight:2020-01-01" },
					// 23:30 UTC on the 14th is the 15th in UTC+1.
					{
						...weight("2026-12-15", 82),
						date: Date.parse("2026-12-14T23:30:00Z"),
					},
				],
			}),
		).toEqual({ saved: 1, skipped: 0, failed: 1 });
	});

	it("rejects malformed keys and oversized batches", async () => {
		const t = athlete();
		for (const key of ["workout:abc", "weight:2026-02-30", "other:1"])
			await expect(
				t.mutation(api.healthImports.importItems, {
					items: [{ kind: "skip", key }],
				}),
			).rejects.toMatchObject({ data: { code: "invalid", field: "key" } });
		await expect(
			t.mutation(api.healthImports.importItems, {
				items: [{ ...run(), key: "weight:2026-12-15" }],
			}),
		).rejects.toMatchObject({ data: { code: "invalid", field: "key" } });
		await expect(
			t.mutation(api.healthImports.importItems, {
				items: Array.from({ length: 51 }, () => run()),
			}),
		).rejects.toMatchObject({ data: { code: "invalid", field: "items" } });
	});

	it("keeps accounts apart", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		const bob = t.withIdentity({ subject: "bob" });
		await alice.mutation(api.healthImports.importItems, { items: [run()] });
		expect(
			await bob.mutation(api.healthImports.importItems, { items: [run()] }),
		).toEqual({ saved: 1, skipped: 0, failed: 0 });
		expect(
			await bob.query(api.healthImports.seen, { keys: [`workout:${UUID}`] }),
		).toEqual([`workout:${UUID}`]);
	});

	it("lets a manual weight win over a Health weight on the same day", async () => {
		const t = athlete();
		await t.mutation(api.healthImports.importItems, {
			items: [weight("2026-12-15", 81.6), weight("2026-12-14", 81.4)],
		});
		await t.mutation(api.bodyMetrics.add, {
			date: Date.parse("2026-12-15T20:00:00Z"),
			weight: 81.3,
			unit: "kg",
		});
		// A manual row without a weight does not hide the Health weight.
		await t.mutation(api.bodyMetrics.add, {
			date: Date.parse("2026-12-14T20:00:00Z"),
			unit: "kg",
			bodyFatPct: 17,
		});
		const list = await t.query(api.bodyMetrics.list, { utcOffsetMinutes: 60 });
		expect(
			list.map(({ weight, source, weightNotCounted }) => ({
				weight,
				source,
				weightNotCounted,
			})),
		).toEqual([
			{ weight: 81.3, source: undefined, weightNotCounted: undefined },
			{ weight: 81.6, source: "appleHealth", weightNotCounted: true },
			{ weight: undefined, source: undefined, weightNotCounted: undefined },
			{ weight: 81.4, source: "appleHealth", weightNotCounted: undefined },
		]);
		expect(await t.query(api.bodyMetrics.latest, {})).toMatchObject({
			weight: 81.3,
		});
	});

	it("skips a Health weight in latest when a manual weight that day is older", async () => {
		const t = athlete();
		await t.mutation(api.bodyMetrics.add, {
			date: Date.parse("2026-12-15T05:00:00Z"),
			weight: 81.3,
			unit: "kg",
		});
		await t.mutation(api.healthImports.importItems, {
			items: [weight("2026-12-15", 81.6)],
		});
		expect(await t.query(api.bodyMetrics.latest, {})).toMatchObject({
			weight: 81.3,
		});
		await expect(
			t.query(api.bodyMetrics.latest, { utcOffsetMinutes: 15 * 60 }),
		).rejects.toMatchObject({ data: { code: "invalid" } });
	});

	it("removes the ledger with the account and leaves it out of the export", async () => {
		const t = athlete();
		await t.mutation(api.healthImports.importItems, {
			items: [run(), weight("2026-12-15", 81.6)],
		});
		expect(exportTables).not.toContain("healthImports");
		expect(exportTables).not.toContain("bodyWeights");
		expect(exportTables).not.toContain("bodyFatReadings");
		await t.mutation(api.bodyMetrics.add, { unit: "kg", bodyFatPct: 18 });
		expect(
			await t.run((ctx) => ctx.db.query("bodyWeights").unique()),
		).toMatchObject({ source: "appleHealth", weight: 81.6 });
		await t.run((ctx) =>
			deletePersonalData(ctx, "alice", { budget: 100, keepPreferences: false }),
		);
		expect(
			await t.run((ctx) => ctx.db.query("healthImports").collect()),
		).toEqual([]);
		expect(await t.run((ctx) => ctx.db.query("bodyWeights").collect())).toEqual(
			[],
		);
		expect(
			await t.run((ctx) => ctx.db.query("bodyFatReadings").collect()),
		).toEqual([]);
	});
});
