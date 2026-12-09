/// <reference types="vite/client" />

import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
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
