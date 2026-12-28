/// <reference types="vite/client" />

import type { FunctionReturnType } from "convex/server";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { WORK_SET_LIMIT } from "./sessionHistory";

const modules = import.meta.glob("../**/*.*s");
const exerciseId = "shipped:exercise:barbell-bench-press";
const DAY = 24 * 60 * 60 * 1000;
const start = Date.UTC(2026, 0, 1, 9);
const OVERSIZED = 1_150;

type Row = { id: Id<"workoutSessions">; sets: number; oversized: boolean };

/**
 * 60 finished Strength Sessions for alice, newest first in `rows`. The
 * newest 30 are 29 oversized ones (33,350 Sets, past Convex's 32,000-document
 * read limit on their own) and one at exactly {@link WORK_SET_LIMIT}; older
 * ones mix normal and oversized. A run makes activity pages mix sports
 * (APP-2053). Convex's transaction limits are enforced.
 */
async function seed() {
	// Enforce Convex's read and write limits, as production does.
	const t = convexTest({ schema, modules, transactionLimits: true });
	const rows: Row[] = [];
	// Newest first: the first 30 rows hold 29 oversized sessions (33,350 Sets)
	// and one at the limit; older rows are mostly normal.
	const plan = Array.from({ length: 60 }, (_, index) =>
		index === 10 || index === 45
			? WORK_SET_LIMIT
			: index < 30 || index % 5 === 0
				? OVERSIZED
				: 3,
	);
	for (let day = 0; day < plan.length; day++) {
		const sets = plan[plan.length - 1 - day] ?? 0;
		const at = start + day * DAY;
		const id = await t.run(async (ctx) => {
			const id = await ctx.db.insert("workoutSessions", {
				userId: "alice",
				date: at,
				startTime: at,
				endTime: at + 45 * 60_000,
				status: "completed",
			});
			for (let index = 0; index < sets; index++)
				await ctx.db.insert("sets", {
					userId: "alice",
					sessionId: id,
					exerciseId,
					setNumber: index + 1,
					reps: 5,
					weight: index === 0 ? 40 : 100,
					unit: "kg",
					setType: index === 0 ? "warmup" : "working",
					loggedAt: at + 60_000,
				});
			return id;
		});
		rows.unshift({ id, sets, oversized: sets > WORK_SET_LIMIT });
	}
	const run = await t.run(async (ctx) => {
		const run = await ctx.db.insert("activities", {
			userId: "alice",
			clientEntryId: "run-1",
			sport: "running",
			occurredAt: start + 19.5 * DAY,
			durationSeconds: 1800,
			createdAt: start,
			updatedAt: start,
		});
		await ctx.db.insert("enduranceActivityDetails", {
			activityId: run,
			userId: "alice",
			distanceMeters: 5000,
			sport: "running",
			occurredAt: start + 19.5 * DAY,
		});
		return run;
	});
	expect(rows.filter((row) => row.oversized)).toHaveLength(34);
	expect(rows.reduce((total, row) => total + row.sets, 0)).toBeGreaterThan(
		32_000,
	);
	return { athlete: t.withIdentity({ subject: "alice" }), rows, run };
}

/** The work a normal row must carry, or none for an oversized one. */
function work(row: Row) {
	return row.oversized
		? { setCount: undefined, volumeKg: undefined }
		: { setCount: row.sets - 1, volumeKg: (row.sets - 1) * 500 };
}

describe("strength work reads stay bounded (APP-2053)", () => {
	it("listRecentFinished keeps all 50 rows, with work only where complete", async () => {
		const { athlete, rows } = await seed();
		const recent = await athlete.query(api.workoutSessions.listRecentFinished, {
			limit: 50,
		});
		expect(
			recent.map(({ _id, setCount, volumeKg }) => ({
				id: _id,
				setCount,
				volumeKg,
			})),
		).toEqual(rows.slice(0, 50).map((row) => ({ id: row.id, ...work(row) })));
	});

	it("listHistory pages through every session once at 50 rows a page", async () => {
		const { athlete, rows } = await seed();
		const seen: { id: string; setCount?: number; volumeKg?: number }[] = [];
		let cursor: string | null = null;
		for (;;) {
			const page: FunctionReturnType<typeof api.workoutSessions.listHistory> =
				await athlete.query(api.workoutSessions.listHistory, {
					paginationOpts: { numItems: 50, cursor },
				});
			seen.push(
				...page.page.map(({ _id, setCount, volumeKg }) => ({
					id: _id,
					setCount,
					volumeKg,
				})),
			);
			if (page.isDone) break;
			cursor = page.continueCursor;
		}
		expect(seen).toEqual(rows.map((row) => ({ id: row.id, ...work(row) })));
	});

	it("activities.list keeps mixed 30-row pages whole with work only where complete", async () => {
		const { athlete, rows, run } = await seed();
		const seen: {
			id: string;
			setCount?: number;
			volumeKg?: number;
			recordCount?: number;
		}[] = [];
		let cursor: string | null = null;
		for (;;) {
			const page: FunctionReturnType<typeof api.activities.list> =
				await athlete.query(api.activities.list, {
					work: true,
					limit: 30,
					cursor,
				});
			seen.push(
				...page.items.map(({ id, setCount, volumeKg, recordCount }) => ({
					id,
					setCount,
					volumeKg,
					recordCount,
				})),
			);
			if (page.isDone) break;
			cursor = page.cursor;
		}
		// The run sits between day 20 and day 19, after 40 strength rows.
		const expected = rows.map((row) => ({
			id: row.id as string,
			...work(row),
			recordCount: row.oversized ? undefined : 0,
		}));
		expected.splice(40, 0, {
			id: run,
			setCount: undefined,
			volumeKg: undefined,
			recordCount: undefined,
		});
		expect(seen).toEqual(expected);
	});
});
