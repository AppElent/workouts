/// <reference types="vite/client" />

import type { FunctionReturnType } from "convex/server";
import { getDocumentSize } from "convex/values";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import schema from "../schema";
import { sessionSummaries, WORK_SET_LIMIT, workBudget } from "./sessionHistory";
import {
	MAX_SESSION_EXERCISES,
	MAX_SESSION_PLANNED_SETS,
} from "./strengthSession";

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

// These seed tens of thousands of documents, which takes seconds on CI.
const SEEDED = { timeout: 120_000 };

describe("strength work reads stay bounded (APP-2053)", SEEDED, () => {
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
		const sizes: number[] = [];
		let cursor: string | null = null;
		for (;;) {
			const page: FunctionReturnType<typeof api.workoutSessions.listHistory> =
				await athlete.query(api.workoutSessions.listHistory, {
					paginationOpts: { numItems: 50, cursor },
				});
			sizes.push(page.page.length);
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
		expect(sizes).toEqual([50, 10]);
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
		const sizes: number[] = [];
		let cursor: string | null = null;
		for (;;) {
			const page: FunctionReturnType<typeof api.activities.list> =
				await athlete.query(api.activities.list, {
					work: true,
					limit: 30,
					cursor,
				});
			sizes.push(page.items.length);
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
		expect(sizes).toEqual([30, 30, 1]);
		expect(seen).toEqual(expected);
	});

	it("activities.list counts records on a normal session next to an oversized one", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		const athlete = t.withIdentity({ subject: "alice" });
		const routineId = await athlete.mutation(api.routines.create, {
			name: "Push A",
			exercises: [{ exerciseId, defaultSets: 1, defaultReps: 5 }],
		});
		const finished = async (weight: number) => {
			const sessionId = await athlete.mutation(api.routines.startSession, {
				routineId,
			});
			await athlete.mutation(api.sets.add, {
				operationId: crypto.randomUUID(),
				sessionId,
				exerciseId,
				setNumber: 1,
				reps: 5,
				weight,
				unit: "kg",
				setType: "working",
			});
			await athlete.mutation(api.workoutSessions.finish, { id: sessionId });
			return sessionId;
		};
		const first = await finished(60);
		const oversized = await insertSession(
			t,
			Date.now(),
			Array.from({ length: WORK_SET_LIMIT + 1 }, () => ({ exerciseId })),
		);
		const second = await finished(70);
		const { items } = await athlete.query(api.activities.list, {
			work: true,
			limit: 30,
		});
		const byId = new Map(items.map((item) => [item.id, item]));
		expect(items).toHaveLength(3);
		expect(byId.get(second)).toMatchObject({
			setCount: 1,
			volumeKg: 350,
			recordCount: 1,
		});
		expect(byId.get(first)).toMatchObject({
			setCount: 1,
			volumeKg: 300,
			recordCount: 0,
		});
		const { setCount, volumeKg, recordCount } = byId.get(oversized) ?? {};
		expect({ setCount, volumeKg, recordCount }).toEqual({});
	});
});

/** A finished Strength Session for alice on day `day` with these Sets. */
async function insertSession(
	t: ReturnType<typeof convexTest>,
	at: number,
	sets: { exerciseId: string; notes?: string }[],
	{ planned = 0, wodNotes }: { planned?: number; wodNotes?: string } = {},
) {
	return t.run(async (ctx) => {
		const id = await ctx.db.insert("workoutSessions", {
			userId: "alice",
			date: at,
			startTime: at,
			endTime: at + 45 * 60_000,
			status: "completed",
			// `planned` exercises of 100 Planned Sets each, a large session doc.
			exercises: planned
				? Array.from({ length: planned }, (_, index) => ({
						exerciseId: `${exerciseId}-${index}`,
						plannedSets: Array.from({ length: 100 }, () => ({
							reps: 5,
							weight: 100,
							unit: "kg" as const,
						})),
					}))
				: undefined,
		});
		if (wodNotes !== undefined) {
			const wodId = await ctx.db.insert("wods", {
				userId: "alice",
				name: "Fran",
				type: "forTime",
				movements: [],
				isDefault: false,
			});
			await ctx.db.insert("wodResults", {
				userId: "alice",
				wodId,
				sessionId: id,
				date: at,
				rxScaled: "rx",
				timeSeconds: 300,
				notes: wodNotes,
			});
		}
		for (const [index, set] of sets.entries())
			await ctx.db.insert("sets", {
				userId: "alice",
				sessionId: id,
				exerciseId: set.exerciseId,
				setNumber: index + 1,
				reps: 5,
				weight: 100,
				unit: "kg",
				setType: "working",
				loggedAt: at + 60_000,
				notes: set.notes,
			});
		return id;
	});
}

async function personalExercise(
	t: ReturnType<typeof convexTest>,
	name: string,
	notes?: string,
) {
	return t.run((ctx) =>
		ctx.db.insert("exercises", {
			name,
			muscleGroups: ["chest"],
			category: "compound",
			equipment: "barbell",
			notes,
			isDefault: false,
			userId: "alice",
		}),
	);
}

/**
 * Rows past the page's work budget: work stops at one row and every later row
 * has none, so what shows is complete. `from` skips rows that never had work.
 */
function expectWorkPrefix(
	rows: readonly { setCount?: number }[],
	from = 0,
): number {
	const tail = rows.slice(from);
	const withWork = tail.findIndex((row) => row.setCount === undefined);
	const cut = withWork === -1 ? tail.length : withWork;
	expect(cut).toBeGreaterThan(0);
	expect(cut).toBeLessThan(tail.length);
	for (const row of tail.slice(cut)) expect(row.setCount).toBeUndefined();
	return cut;
}

describe("a page's work budget (APP-2053)", SEEDED, () => {
	it("keeps 50-row lists of Sets with long notes within the byte limit", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		const notes = "漢".repeat(500);
		for (let day = 0; day < 50; day++)
			await insertSession(
				t,
				start + day * DAY,
				Array.from({ length: WORK_SET_LIMIT }, () => ({ exerciseId, notes })),
			);
		const athlete = t.withIdentity({ subject: "alice" });
		const recent = await athlete.query(api.workoutSessions.listRecentFinished, {
			limit: 50,
		});
		expect(recent).toHaveLength(50);
		const cut = expectWorkPrefix(recent);
		for (const row of recent.slice(0, cut))
			expect(row).toMatchObject({
				setCount: WORK_SET_LIMIT,
				volumeKg: WORK_SET_LIMIT * 500,
			});
		const history = await athlete.query(api.workoutSessions.listHistory, {
			paginationOpts: { numItems: 50, cursor: null },
		});
		expect(history.page.map((row) => row.setCount)).toEqual(
			recent.map((row) => row.setCount),
		);
	});

	it("keeps lookups of many Personal Exercises within the index range limit", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		for (let day = 0; day < 29; day++) {
			const sets = [];
			for (let index = 0; index < 145; index++)
				sets.push({
					exerciseId: await personalExercise(t, `Lift ${day}.${index}`),
				});
			await insertSession(t, start + day * DAY, sets);
		}
		await insertSession(
			t,
			start + 29 * DAY,
			Array.from({ length: 650 }, () => ({ exerciseId })),
		);
		const { items } = await t
			.withIdentity({ subject: "alice" })
			.query(api.activities.list, { work: true, limit: 30 });
		expect(items).toHaveLength(30);
		expect(items[0]?.setCount).toBeUndefined();
		const cut = expectWorkPrefix(items, 1);
		for (const row of items.slice(1, cut + 1))
			expect(row).toMatchObject({ setCount: 145, recordCount: 0 });
	});

	it("keeps lookups of large Personal Exercises within the byte limit", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		for (let day = 0; day < 29; day++)
			await insertSession(t, start + day * DAY, [
				{
					exerciseId: await personalExercise(
						t,
						`Lift ${day}`,
						"x".repeat(600_000),
					),
				},
			]);
		await insertSession(
			t,
			start + 29 * DAY,
			Array.from({ length: 650 }, () => ({ exerciseId })),
		);
		const { items } = await t
			.withIdentity({ subject: "alice" })
			.query(api.activities.list, { work: true, limit: 30 });
		expect(items).toHaveLength(30);
		expectWorkPrefix(items, 1);
	});

	it("leaves room for the page's own large documents and WOD results", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		const notes = "漢".repeat(500);
		const long = (length: number) =>
			Array.from({ length }, () => ({ exerciseId, notes }));
		for (let day = 0; day < 29; day++)
			await insertSession(t, start + day * DAY, long(1_100), {
				wodNotes: "x".repeat(350_000),
			});
		const newest = await insertSession(t, start + 29 * DAY, long(10), {
			wodNotes: "x".repeat(350_000),
		});
		const { items } = await t
			.withIdentity({ subject: "alice" })
			.query(api.activities.list, { work: true, limit: 30 });
		expect(items).toHaveLength(30);
		expect(items[0]).toMatchObject({
			id: newest,
			setCount: 10,
			hasWodResult: true,
		});
		expect(items.every((item) => item.hasWodResult)).toBe(true);
	});

	it("leaves room for large session plans in both 50-row lists", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		const notes = "漢".repeat(500);
		const long = (length: number) =>
			Array.from({ length }, () => ({ exerciseId, notes }));
		for (let day = 0; day < 49; day++)
			await insertSession(t, start + day * DAY, long(650), { planned: 60 });
		const newest = await insertSession(t, start + 49 * DAY, long(10), {
			planned: 60,
		});
		const athlete = t.withIdentity({ subject: "alice" });
		const recent = await athlete.query(api.workoutSessions.listRecentFinished, {
			limit: 50,
		});
		expect(recent).toHaveLength(50);
		expect(recent[0]).toMatchObject({ _id: newest, setCount: 10 });
		const history = await athlete.query(api.workoutSessions.listHistory, {
			paginationOpts: { numItems: 50, cursor: null },
		});
		expect(history.page).toHaveLength(50);
		expect(history.page[0]).toMatchObject({ _id: newest, setCount: 10 });
	});

	it("keeps work for a normal session after 29 oversized ones with long notes", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		const notes = "漢".repeat(500);
		const normal = await insertSession(t, start, [{ exerciseId }]);
		for (let day = 1; day < 30; day++)
			await insertSession(
				t,
				start + day * DAY,
				Array.from({ length: 1_150 }, () => ({ exerciseId, notes })),
			);
		const athlete = t.withIdentity({ subject: "alice" });
		const expected = { setCount: 1, volumeKg: 500 };
		const { items } = await athlete.query(api.activities.list, {
			work: true,
			limit: 30,
		});
		expect(items[items.length - 1]).toMatchObject({ id: normal, ...expected });
		const recent = await athlete.query(api.workoutSessions.listRecentFinished, {
			limit: 50,
		});
		expect(recent[recent.length - 1]).toMatchObject({
			_id: normal,
			...expected,
		});
		const history = await athlete.query(api.workoutSessions.listHistory, {
			paginationOpts: { numItems: 50, cursor: null },
		});
		expect(history.page[history.page.length - 1]).toMatchObject({
			_id: normal,
			...expected,
		});
	});

	it("gives no row work when the backend cannot report its usage", async () => {
		const failing = {
			meta: {
				getTransactionMetrics: () => Promise.reject(new Error("unsupported")),
			},
		} as unknown as QueryCtx;
		expect(await workBudget(failing)).toMatchObject({ exhausted: true });
		const malformed = {
			meta: { getTransactionMetrics: async () => ({}) },
		} as unknown as QueryCtx;
		expect(await workBudget(malformed)).toMatchObject({ exhausted: true });
	});
});

/** A full 1RM snapshot, the largest a session exercise carries. */
const snapshot = {
	value: 140,
	unit: "kg" as const,
	date: start,
	source: "calculated" as const,
	formula: "epley",
	performance: { weight: 120, reps: 5, unit: "kg" as const },
};

/**
 * The largest plan a Strength Session accepts (APP-2283): every exercise it
 * may hold, each with full references, and every Planned Set it may plan.
 */
function largestPlan() {
	const perExercise = MAX_SESSION_PLANNED_SETS / MAX_SESSION_EXERCISES;
	return Array.from({ length: MAX_SESSION_EXERCISES }, (_, index) => ({
		exerciseId: `${exerciseId}-${index}`.padEnd(64, "x"),
		references: { measured: snapshot, estimated: snapshot, manual: snapshot },
		plannedSets: Array.from({ length: perExercise }, () => ({
			reps: 1000,
			weight: 1999.75,
			unit: "kg" as const,
			percentOfOneRepMax: 87.5,
		})),
	}));
}

describe("non-Set reads stay bounded (APP-2283)", SEEDED, () => {
	it("activities.list pages through sessions whose WOD results hold 600,000-byte notes", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		const sessions: Id<"workoutSessions">[] = [];
		for (let day = 0; day < 30; day++)
			sessions.unshift(
				await insertSession(t, start + day * DAY, [{ exerciseId }], {
					wodNotes: "x".repeat(600_000),
				}),
			);
		const run = await t.run(async (ctx) => {
			const occurredAt = start + 9.5 * DAY;
			const run = await ctx.db.insert("activities", {
				userId: "alice",
				clientEntryId: "run-1",
				sport: "running",
				occurredAt,
				durationSeconds: 1800,
				createdAt: start,
				updatedAt: start,
			});
			await ctx.db.insert("enduranceActivityDetails", {
				activityId: run,
				userId: "alice",
				distanceMeters: 5000,
				sport: "running",
				occurredAt,
			});
			return run;
		});
		const athlete = t.withIdentity({ subject: "alice" });
		const pages: FunctionReturnType<typeof api.activities.list>["items"][] = [];
		let cursor: string | null = null;
		for (;;) {
			const page: FunctionReturnType<typeof api.activities.list> =
				await athlete.query(api.activities.list, {
					work: true,
					limit: 30,
					cursor,
				});
			pages.push(page.items);
			if (page.isDone) break;
			cursor = page.cursor;
		}
		const expected: string[] = [...sessions];
		expected.splice(20, 0, run);
		expect(pages.map((page) => page.length)).toEqual([30, 1]);
		expect(pages.flat().map((item) => item.id)).toEqual(expected);
		// The newest rows know their WOD result; once the budget runs out the
		// rest come without the answer, never as "no WOD".
		const strength = pages[0]?.filter((item) => item.sport === "strength");
		const known = strength?.filter((item) => item.hasWodResult === true) ?? [];
		expect(known.length).toBeGreaterThan(0);
		expect(strength?.slice(0, known.length)).toEqual(known);
		for (const item of strength?.slice(known.length) ?? [])
			expect(item.hasWodResult).toBeUndefined();
		expectCompleteWork(strength ?? []);
	});

	it("keeps both 50-row strength lists loading at the largest accepted plan", async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		const exercises = largestPlan();
		const sessions: Id<"workoutSessions">[] = [];
		for (let day = 0; day < 50; day++)
			sessions.unshift(
				await t.run(async (ctx) => {
					const at = start + day * DAY;
					const id = await ctx.db.insert("workoutSessions", {
						userId: "alice",
						date: at,
						startTime: at,
						endTime: at + 45 * 60_000,
						status: "completed",
						exercises,
					});
					await ctx.db.insert("sets", {
						userId: "alice",
						sessionId: id,
						exerciseId,
						setNumber: 1,
						reps: 5,
						weight: 100,
						unit: "kg",
						setType: "working",
						loggedAt: at + 60_000,
					});
					return id;
				}),
			);
		const doc = await t.run((ctx) => ctx.db.get(sessions[0]));
		// 50 of them stay well inside Convex's 16 MiB read limit.
		expect(50 * getDocumentSize(doc ?? {})).toBeLessThan(8 * (1 << 20));
		const athlete = t.withIdentity({ subject: "alice" });
		const recent = await athlete.query(api.workoutSessions.listRecentFinished, {
			limit: 50,
		});
		expect(recent.map((row) => row._id)).toEqual(sessions);
		for (const row of recent)
			expect(row).toMatchObject({ setCount: 1, volumeKg: 500 });
		const history = await athlete.query(api.workoutSessions.listHistory, {
			paginationOpts: { numItems: 50, cursor: null },
		});
		expect(history.page).toEqual(recent);
		const { items } = await athlete.query(api.activities.list, {
			work: true,
			limit: 30,
		});
		expect(items.map((item) => item.id)).toEqual(sessions.slice(0, 30));
		for (const item of items)
			expect(item).toMatchObject({ setCount: 1, hasWodResult: false });
	});
});

/**
 * The largest plan sessions accepted before the caps (APP-2283): 90 exercises
 * of 100 Planned Sets, each with full references, about 560 KB a document.
 */
function legacyPlan() {
	return Array.from({ length: 90 }, (_, index) => ({
		exerciseId: `${exerciseId}-${index}`,
		references: { measured: snapshot, estimated: snapshot, manual: snapshot },
		plannedSets: Array.from({ length: 100 }, () => ({
			reps: 1000,
			weight: 1999.75,
			unit: "kg" as const,
			percentOfOneRepMax: 87.5,
		})),
	}));
}

describe("sessions planned before the caps (APP-2283)", SEEDED, () => {
	async function seedLegacy(
		count: number,
		{
			routine = false,
			offset = 0,
		}: { routine?: boolean; offset?: number } = {},
	) {
		const t = convexTest({ schema, modules, transactionLimits: true });
		const exercises = legacyPlan();
		const routineId = routine
			? await t.run((ctx) =>
					ctx.db.insert("routines", {
						userId: "alice",
						name: "Legacy",
						exercises: [{ exerciseId, defaultSets: 1, defaultReps: 5 }],
					}),
				)
			: undefined;
		const sessions: Id<"workoutSessions">[] = [];
		for (let day = 0; day < count; day++)
			sessions.unshift(
				await t.run(async (ctx) => {
					const at = start + day * DAY + offset;
					const id = await ctx.db.insert("workoutSessions", {
						userId: "alice",
						date: at,
						startTime: at,
						endTime: at + 45 * 60_000,
						status: "completed",
						exercises,
						...(routineId ? { routineId } : {}),
					});
					await ctx.db.insert("sets", {
						userId: "alice",
						sessionId: id,
						exerciseId,
						setNumber: 1,
						reps: 5,
						weight: 100,
						unit: "kg",
						setType: "working",
						loggedAt: at + 60_000,
					});
					return id;
				}),
			);
		const doc = await t.run((ctx) => ctx.db.get(sessions[0]));
		// 30 of them alone pass Convex's 16 MiB read limit.
		expect(30 * getDocumentSize(doc ?? {})).toBeGreaterThan(16 * (1 << 20));
		return { athlete: t.withIdentity({ subject: "alice" }), sessions };
	}

	it("listRecentFinished returns the newest that fit, with their work", async () => {
		const { athlete, sessions } = await seedLegacy(50);
		const recent = await athlete.query(api.workoutSessions.listRecentFinished, {
			limit: 50,
		});
		expect(recent.length).toBeGreaterThanOrEqual(8);
		expect(recent.map((row) => row._id)).toEqual(
			sessions.slice(0, recent.length),
		);
		for (const row of recent) expect(row).toMatchObject({ setCount: 1 });
	});

	it("listHistory pages through all of them once, splitting as the client does", async () => {
		// Unnamed, so each row also reads its routine's name.
		const { athlete, sessions } = await seedLegacy(50, { routine: true });
		type Page = FunctionReturnType<typeof api.workoutSessions.listHistory>;
		type Row = Page["page"][number];
		const read = (cursor: string | null, endCursor?: string) =>
			athlete.query(api.workoutSessions.listHistory, {
				paginationOpts: { numItems: 50, cursor, endCursor },
			}) as Promise<Page>;
		let splits = 0;
		// usePaginatedQuery drops a split page and loads its two halves.
		async function rows(
			cursor: string | null,
			endCursor?: string,
		): Promise<{ rows: Row[]; page: Page }> {
			const page = await read(cursor, endCursor);
			if (page.pageStatus !== "SplitRequired" || !page.splitCursor)
				return { rows: page.page, page };
			splits++;
			expect(page.page).toEqual([]);
			const first = await rows(cursor, page.splitCursor);
			const second = await rows(page.splitCursor, page.continueCursor);
			return { rows: [...first.rows, ...second.rows], page };
		}
		const seen: Row[] = [];
		let cursor: string | null = null;
		for (;;) {
			const { rows: found, page } = await rows(cursor);
			seen.push(...found);
			if (page.isDone) break;
			cursor = page.continueCursor;
		}
		expect(splits).toBeGreaterThan(0);
		expect(seen.map((row) => row._id)).toEqual(sessions);
		for (const row of seen) expect(row.name).toBe("Legacy");
	});

	it("activities.list continues after a short page of fractional dates", async () => {
		const { athlete, sessions } = await seedLegacy(29, { offset: 0.5 });
		const seen: string[] = [];
		let cursor: string | null = null;
		for (;;) {
			const page: FunctionReturnType<typeof api.activities.list> =
				await athlete.query(api.activities.list, {
					work: true,
					limit: 30,
					cursor,
				});
			seen.push(...page.items.map((item) => item.id));
			if (page.isDone) break;
			expect(page.items.length).toBeGreaterThan(0);
			cursor = page.cursor;
		}
		expect(seen).toEqual(sessions);
	});

	it("activities.list pages through all of them once, mixed with a run", async () => {
		const { athlete, sessions } = await seedLegacy(40);
		const run = await athlete.run(async (ctx) => {
			const occurredAt = start + 29.5 * DAY;
			const run = await ctx.db.insert("activities", {
				userId: "alice",
				clientEntryId: "run-1",
				sport: "running",
				occurredAt,
				durationSeconds: 1800,
				createdAt: start,
				updatedAt: start,
			});
			await ctx.db.insert("enduranceActivityDetails", {
				activityId: run,
				userId: "alice",
				distanceMeters: 5000,
				sport: "running",
				occurredAt,
			});
			return run;
		});
		for (const work of [true, false]) {
			const seen: string[] = [];
			let cursor: string | null = null;
			for (;;) {
				const page: FunctionReturnType<typeof api.activities.list> =
					await athlete.query(api.activities.list, {
						work,
						limit: 30,
						cursor,
					});
				expect(page.items.length).toBeGreaterThan(0);
				seen.push(...page.items.map((item) => item.id));
				if (page.isDone) break;
				cursor = page.cursor;
			}
			const expected: string[] = [...sessions];
			expected.splice(10, 0, run);
			expect(seen).toEqual(expected);
		}
	});
});

it(
	"activities.list fills a strength-only page past the WOD marker budget (APP-2283)",
	SEEDED,
	async () => {
		const t = convexTest({ schema, modules, transactionLimits: true });
		const sessions: Id<"workoutSessions">[] = [];
		for (let day = 0; day < 30; day++)
			sessions.unshift(
				await insertSession(t, start + day * DAY, [{ exerciseId }], {
					wodNotes: "x".repeat(600_000),
				}),
			);
		const { items, isDone } = await t
			.withIdentity({ subject: "alice" })
			.query(api.activities.list, { sport: "strength", work: true, limit: 30 });
		expect(items.map((item) => item.id)).toEqual(sessions);
		expect(isDone).toBe(false);
		const known = items.findIndex((item) => item.hasWodResult !== true);
		// 30 results of 600,000 bytes don't fit: the budget runs out mid-page.
		expect(known).toBeGreaterThan(0);
		for (const item of items.slice(known))
			expect(item.hasWodResult).toBeUndefined();
		expectCompleteWork(items);
	},
);

/** Work, where a row has it, is whole; once a row has none, no later row has. */
function expectCompleteWork(
	rows: readonly { setCount?: number; volumeKg?: number }[],
) {
	const cut = rows.findIndex((row) => row.setCount === undefined);
	for (const [index, row] of rows.entries()) {
		const whole = cut === -1 || index < cut;
		expect(row.setCount).toBe(whole ? 1 : undefined);
		// One working Set of 5 × 100 kg.
		expect(row.volumeKg).toBe(whole ? 500 : undefined);
	}
}

describe("routine names without the backend's usage (APP-2323)", SEEDED, () => {
	const unreported = [
		["rejects", () => Promise.reject(new Error("unsupported"))],
		["is malformed", async () => ({})],
	] as const;

	/** Alice's unnamed sessions, newest first, one per routine of `sizes` bytes. */
	async function seedRoutines(sizes: readonly number[]) {
		const t = convexTest({ schema, modules, transactionLimits: true });
		const ids = await t.run(async (ctx) => {
			const ids: Id<"workoutSessions">[] = [];
			for (const [index, size] of sizes.entries()) {
				const routineId = await ctx.db.insert("routines", {
					userId: "alice",
					name: `Routine ${index}`,
					exercises: [
						{
							exerciseId: exerciseId.padEnd(size, "x"),
							defaultSets: 3,
							defaultReps: 5,
						},
					],
				});
				const at = start - index * DAY;
				const id = await ctx.db.insert("workoutSessions", {
					userId: "alice",
					date: at,
					startTime: at,
					endTime: at + 45 * 60_000,
					status: "completed",
					routineId,
				});
				await ctx.db.insert("sets", {
					userId: "alice",
					sessionId: id,
					exerciseId,
					setNumber: 1,
					reps: 5,
					weight: 100,
					unit: "kg",
					setType: "working",
					loggedAt: at + 60_000,
				});
				ids.push(id);
			}
			return ids;
		});
		return { t, ids };
	}

	async function summarize(
		t: Awaited<ReturnType<typeof seedRoutines>>["t"],
		ids: readonly Id<"workoutSessions">[],
		getTransactionMetrics: () => Promise<unknown>,
	) {
		return t.run(async (ctx) => {
			const sessions = [];
			for (const id of ids) {
				const session = await ctx.db.get(id);
				if (session) sessions.push(session);
			}
			const blind = Object.assign(Object.create(ctx), {
				meta: { ...ctx.meta, getTransactionMetrics },
			}) as QueryCtx;
			return sessionSummaries(blind, "alice", sessions);
		});
	}

	for (const [label, metrics] of unreported) {
		it(`names a 50-row page when the usage ${label}, without work`, async () => {
			const { t, ids } = await seedRoutines(Array(50).fill(200));
			const { summaries, complete } = await summarize(t, ids, metrics);
			expect(complete).toBe(true);
			expect(summaries.map((row) => row.name)).toEqual(
				ids.map((_, index) => `Routine ${index}`),
			);
			for (const row of summaries) {
				expect(row.setCount).toBeUndefined();
				expect(row.volumeKg).toBeUndefined();
			}
		});

		it(`stops naming past the fixed share when the usage ${label}`, async () => {
			// Two 400,000-byte routines leave less than a whole document of the
			// 1.75 MiB share, so the third and later sessions stay unnamed.
			const { t, ids } = await seedRoutines([400_000, 400_000, 200, 200]);
			const { summaries, complete } = await summarize(t, ids, metrics);
			expect(complete).toBe(false);
			expect(summaries.map((row) => row.name)).toEqual([
				"Routine 0",
				"Routine 1",
				undefined,
				undefined,
			]);
		});
	}

	it("keeps the measured budget when the backend reports its usage", async () => {
		const { t, ids } = await seedRoutines([400_000, 400_000, 200, 200]);
		const { summaries, complete } = await t.run(async (ctx) => {
			const sessions = [];
			for (const id of ids) {
				const session = await ctx.db.get(id);
				if (session) sessions.push(session);
			}
			return sessionSummaries(ctx, "alice", sessions);
		});
		expect(complete).toBe(true);
		expect(summaries.map((row) => row.name)).toEqual(
			ids.map((_, index) => `Routine ${index}`),
		);
		expect(summaries.every((row) => row.setCount === 1)).toBe(true);
	});
});
