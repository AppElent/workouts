/// <reference types="vite/client" />

import type { FunctionReturnType, GenericDocument } from "convex/server";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

type Client = ReturnType<ReturnType<typeof convexTest>["withIdentity"]>;

async function exportedRows(client: Client, table: string) {
	const rows: GenericDocument[] = [];
	let cursor: { table: string; cursor: string | null } | null = null;
	do {
		const page: FunctionReturnType<typeof api.exportData.personalPage> =
			await client.query(api.exportData.personalPage, { cursor });
		if (page.table === table) rows.push(...page.rows);
		cursor = page.next;
	} while (cursor);
	return rows;
}

describe("weekly distance goals", () => {
	it("keeps one goal per sport, private to the account", async () => {
		const t = convexTest(schema, modules);
		await expect(t.query(api.enduranceGoals.list, {})).rejects.toMatchObject({
			data: { code: "unauthenticated" },
		});
		const alice = t.withIdentity({ subject: "alice" });
		const bob = t.withIdentity({ subject: "bob" });
		expect(await alice.query(api.enduranceGoals.list, {})).toEqual({
			running: null,
			cycling: null,
		});
		await alice.mutation(api.enduranceGoals.set, {
			sport: "running",
			weeklyDistanceMeters: 25_000,
		});
		await alice.mutation(api.enduranceGoals.set, {
			sport: "running",
			weeklyDistanceMeters: 30_000,
		});
		await alice.mutation(api.enduranceGoals.set, {
			sport: "cycling",
			weeklyDistanceMeters: 100_000,
		});
		expect(await alice.query(api.enduranceGoals.list, {})).toEqual({
			running: 30_000,
			cycling: 100_000,
		});
		expect(await bob.query(api.enduranceGoals.list, {})).toEqual({
			running: null,
			cycling: null,
		});
		expect(await exportedRows(alice, "enduranceGoals")).toHaveLength(2);
		expect(await exportedRows(bob, "enduranceGoals")).toHaveLength(0);
		await alice.mutation(api.enduranceGoals.remove, { sport: "running" });
		await alice.mutation(api.enduranceGoals.remove, { sport: "running" });
		expect(await alice.query(api.enduranceGoals.list, {})).toEqual({
			running: null,
			cycling: 100_000,
		});
	});

	it("accepts whole kilometres from 1 to 1000 only", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		for (const weeklyDistanceMeters of [0, 500, 1500, 1_001_000, -1000]) {
			await expect(
				alice.mutation(api.enduranceGoals.set, {
					sport: "running",
					weeklyDistanceMeters,
				}),
			).rejects.toMatchObject({ data: { code: "invalid" } });
		}
		for (const weeklyDistanceMeters of [1000, 1_000_000]) {
			await alice.mutation(api.enduranceGoals.set, {
				sport: "running",
				weeklyDistanceMeters,
			});
		}
	});
});

const DAY = 86_400_000;
const start = 1_780_000_000_000;

describe("best efforts", () => {
	it("follow whole activities and correct at once after an edit or delete", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		const bob = t.withIdentity({ subject: "bob" });
		const log = (
			key: string,
			sport: "running" | "cycling",
			distanceMeters: number,
			durationSeconds: number,
			day: number,
		) =>
			alice.mutation(api.enduranceActivities.create, {
				clientEntryId: key,
				sport,
				occurredAt: start + day * DAY,
				distanceMeters,
				durationSeconds,
			});
		const slow = await log("slow", "running", 6000, 1920, 0); // 5:20 /km
		expect(await alice.query(api.enduranceActivities.bestEfforts, {})).toEqual(
			[],
		);
		const fast = await log("fast", "running", 6400, 1933, 1); // 5:02 /km
		await log("short", "running", 3000, 600, 2); // faster, but under 5 km
		const ride = await log("ride", "cycling", 64_200, 8466, 3);
		await log("ride2", "cycling", 20_000, 3000, 4);
		expect(await alice.query(api.enduranceActivities.bestEfforts, {})).toEqual([
			{
				kind: "fastest5k",
				id: fast,
				occurredAt: start + DAY,
				distanceMeters: 6400,
				durationSeconds: 1933,
			},
			{
				kind: "longestRide",
				id: ride,
				occurredAt: start + 3 * DAY,
				distanceMeters: 64_200,
				durationSeconds: 8466,
			},
		]);
		expect(await bob.query(api.enduranceActivities.bestEfforts, {})).toEqual(
			[],
		);

		await alice.mutation(api.enduranceActivities.update, {
			id: fast,
			occurredAt: start + DAY,
			distanceMeters: 6400,
			durationSeconds: 2200,
		});
		const afterEdit = await alice.query(
			api.enduranceActivities.bestEfforts,
			{},
		);
		expect(afterEdit.find((e) => e.kind === "fastest5k")?.id).toBe(slow);

		await alice.mutation(api.enduranceActivities.remove, { id: slow });
		const afterDelete = await alice.query(
			api.enduranceActivities.bestEfforts,
			{},
		);
		expect(afterDelete.map((e) => e.kind)).toEqual(["longestRide"]);
	});
});
