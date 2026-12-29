/// <reference types="vite/client" />

import { SHIPPED_EXERCISES } from "@foundry/core/exercises";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
	MAX_SESSION_EXERCISES,
	MAX_SESSION_PLANNED_SETS,
} from "./lib/strengthSession";
import schema from "./schema";
import { TRAIN_HUB_SCAN_LIMIT } from "./workoutSessions";

const modules = import.meta.glob("./**/*.*s");
const bench = "shipped:exercise:barbell-bench-press";
const DAY = 24 * 60 * 60 * 1000;
const start = Date.UTC(2026, 10, 1, 9);

type Athlete = ReturnType<ReturnType<typeof convexTest>["withIdentity"]>;

async function session(
	athlete: Athlete,
	day: number,
	{
		name,
		sets = [{ reps: 5, weight: 60 }],
		end = "finish",
	}: {
		name?: string;
		sets?: { reps: number; weight: number; setType?: "warmup" | "working" }[];
		end?: "finish" | "cancel" | "keep";
	} = {},
) {
	const startTime = start + day * DAY;
	const id = await athlete.mutation(api.workoutSessions.create, {
		name,
		startTime,
	});
	for (const [index, set] of sets.entries())
		await athlete.mutation(api.sets.add, {
			operationId: crypto.randomUUID(),
			sessionId: id,
			exerciseId: bench,
			setNumber: index + 1,
			reps: set.reps,
			weight: set.weight,
			unit: "kg",
			setType: set.setType ?? "working",
			loggedAt: startTime + 60_000,
		});
	if (end === "finish")
		await athlete.mutation(api.workoutSessions.finish, {
			id,
			endTime: startTime + 45 * 60_000,
		});
	if (end === "cancel")
		await athlete.mutation(api.workoutSessions.cancel, { id });
	return id;
}

describe("listRecentFinished", () => {
	it("leaves out cancelled and active sessions and adds sets and volume", async () => {
		const athlete = convexTest(schema, modules).withIdentity({
			subject: "alice",
		});
		const done = await session(athlete, 0, {
			name: "Push",
			sets: [
				{ reps: 10, weight: 20, setType: "warmup" },
				{ reps: 5, weight: 100 },
				{ reps: 5, weight: 100 },
			],
		});
		await session(athlete, 1, { end: "cancel" });
		await session(athlete, 2, { end: "keep" });

		const recent = await athlete.query(
			api.workoutSessions.listRecentFinished,
			{},
		);
		expect(recent).toEqual([
			{
				_id: done,
				date: start,
				name: "Push",
				durationSeconds: 45 * 60,
				setCount: 2,
				volumeKg: 1000,
			},
		]);
	});
});

describe("listHistory", () => {
	it("pages through finished sessions, newest first, and only the caller's", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		const bob = t.withIdentity({ subject: "bob" });
		const ids: Id<"workoutSessions">[] = [];
		for (const day of [0, 1, 2]) ids.push(await session(alice, day));
		await session(alice, 3, { end: "cancel" });
		await session(bob, 4);

		const first = await alice.query(api.workoutSessions.listHistory, {
			paginationOpts: { numItems: 2, cursor: null },
		});
		expect(first.page.map((row) => row._id)).toEqual([ids[2], ids[1]]);
		expect(first.isDone).toBe(false);

		const second = await alice.query(api.workoutSessions.listHistory, {
			paginationOpts: { numItems: 2, cursor: first.continueCursor },
		});
		expect(second.page.map((row) => row._id)).toEqual([ids[0]]);
		expect(second.isDone).toBe(true);
	});
});

describe("signed-out callers", () => {
	it("rejects listRecentFinished and listHistory without an identity", async () => {
		const t = convexTest(schema, modules);
		await expect(
			t.query(api.workoutSessions.listRecentFinished, {}),
		).rejects.toThrow();
		await expect(
			t.query(api.workoutSessions.listHistory, {
				paginationOpts: { numItems: 5, cursor: null },
			}),
		).rejects.toThrow();
	});
});

describe("trainHubSummary", () => {
	it("counts finished sessions and keeps each routine's latest finish", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		const bob = t.withIdentity({ subject: "bob" });
		const routine = (athlete: Athlete, name: string) =>
			athlete.mutation(api.routines.create, {
				name,
				exercises: [{ exerciseId: bench, defaultSets: 3, defaultReps: 5 }],
			});
		const fromRoutine = async (
			athlete: Athlete,
			routineId: Id<"routines">,
			day: number,
			end: "finish" | "cancel" | "keep",
		) => {
			const startTime = start + day * DAY;
			const id = await athlete.mutation(api.routines.startSession, {
				routineId,
				startTime,
			});
			await athlete.mutation(api.sets.add, {
				operationId: crypto.randomUUID(),
				sessionId: id,
				exerciseId: bench,
				setNumber: 1,
				reps: 5,
				weight: 60,
				unit: "kg",
				setType: "working",
				loggedAt: startTime + 60_000,
			});
			if (end === "finish")
				await athlete.mutation(api.workoutSessions.finish, {
					id,
					endTime: startTime + 45 * 60_000,
				});
			if (end === "cancel")
				await athlete.mutation(api.workoutSessions.cancel, { id });
		};

		const push = await routine(alice, "Push");
		const pull = await routine(alice, "Pull");
		const legs = await routine(alice, "Legs");
		await fromRoutine(alice, push, 0, "finish");
		await fromRoutine(alice, push, 3, "finish");
		await fromRoutine(alice, push, 5, "cancel");
		await fromRoutine(alice, pull, 1, "finish");
		await fromRoutine(alice, legs, 2, "cancel");
		await session(alice, 4);
		await session(alice, 6, { end: "keep" });

		const bobRoutine = await routine(bob, "Bob");
		await fromRoutine(bob, bobRoutine, 7, "finish");
		await session(bob, 8);

		const summary = await alice.query(api.workoutSessions.trainHubSummary, {});
		expect(summary.finishedCount).toBe(4);
		expect(summary.capped).toBe(false);
		expect(summary.routines).toHaveLength(2);
		expect(summary.routines).toEqual(
			expect.arrayContaining([
				{ routineId: push, lastFinishedAt: start + 3 * DAY + 45 * 60_000 },
				{ routineId: pull, lastFinishedAt: start + DAY + 45 * 60_000 },
			]),
		);
	});

	it("stops counting at the limit and dates a session without an end by its date", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		const routineId = await alice.mutation(api.routines.create, {
			name: "Push",
			exercises: [{ exerciseId: bench, defaultSets: 3, defaultReps: 5 }],
		});
		await t.run(async (ctx) => {
			for (let i = 0; i <= TRAIN_HUB_SCAN_LIMIT; i++)
				await ctx.db.insert("workoutSessions", {
					userId: "alice",
					date: start + i,
					startTime: start + i,
					status: "completed",
					routineId,
				});
		});
		expect(await alice.query(api.workoutSessions.trainHubSummary, {})).toEqual({
			finishedCount: TRAIN_HUB_SCAN_LIMIT,
			capped: true,
			routines: [{ routineId, lastFinishedAt: start + TRAIN_HUB_SCAN_LIMIT }],
		});
	});

	it("requires a signed-in user", async () => {
		const t = convexTest(schema, modules);
		await expect(
			t.query(api.workoutSessions.trainHubSummary, {}),
		).rejects.toThrow();
	});
});

describe("return shapes", () => {
	it("returns sessions as stored, with and without optional fields", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		const bob = t.withIdentity({ subject: "bob" });
		expect(await alice.query(api.workoutSessions.getActive, {})).toBeNull();

		// From before sessions kept their exercises.
		const legacy = {
			userId: "alice",
			date: 1,
			startTime: 1,
			status: "cancelled" as const,
		};
		const legacyId = await t.run((ctx) =>
			ctx.db.insert("workoutSessions", legacy),
		);
		// Gives the next session measured and estimated references to snapshot.
		await session(alice, 0, {
			sets: [
				{ reps: 1, weight: 100 },
				{ reps: 5, weight: 90 },
			],
		});
		await alice.mutation(api.oneRepMaxes.addManual, {
			exerciseId: bench,
			value: 105,
			unit: "kg",
			date: start,
		});
		const routineId = await alice.mutation(api.routines.create, {
			name: "Push",
			exercises: [{ exerciseId: bench, defaultSets: 1, defaultReps: 5 }],
		});
		const id = await alice.mutation(api.routines.startSession, { routineId });
		const active = await alice.query(api.workoutSessions.getActive, {});
		expect(active).toEqual({
			_id: id,
			_creationTime: expect.any(Number),
			userId: "alice",
			date: expect.any(Number),
			startTime: expect.any(Number),
			name: "Push",
			routineId,
			status: "active",
			exercises: [
				{
					exerciseId: bench,
					plannedSets: [
						{ reps: 5, weight: 0, unit: "kg", percentOfOneRepMax: null },
					],
					references: {
						manual: expect.objectContaining({ value: 105 }),
						measured: expect.objectContaining({ value: 100 }),
						estimated: expect.any(Object),
					},
				},
			],
		});
		expect(await alice.query(api.workoutSessions.getById, { id })).toEqual(
			active,
		);
		expect(await bob.query(api.workoutSessions.getById, { id })).toBeNull();
		expect(await bob.query(api.workoutSessions.getActive, {})).toBeNull();

		const recent = await alice.query(api.workoutSessions.listRecent, {});
		expect(recent).toHaveLength(3);
		expect(recent[0]).toEqual(active);
		expect(recent[1]).toMatchObject({
			status: "completed",
			endTime: expect.any(Number),
		});
		expect(recent[2]).toEqual({
			...legacy,
			_id: legacyId,
			_creationTime: expect.any(Number),
		});
	});

	it("adds an exercise by its reference, then finishes, cancels and removes", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		const personal = await alice.mutation(api.exercises.create, {
			name: "Paused bench",
			muscleGroups: ["chest"],
			category: "compound",
			equipment: "barbell",
		});
		const id = await alice.mutation(api.workoutSessions.create, {
			exerciseId: bench,
		});
		for (const exerciseId of [bench, personal])
			expect(
				await alice.mutation(api.workoutSessions.addExercise, {
					sessionId: id,
					exerciseId,
				}),
			).toBe(exerciseId);
		await alice.mutation(api.sets.add, {
			operationId: "set",
			sessionId: id,
			exerciseId: bench,
			setNumber: 1,
			reps: 5,
			weight: 60,
			unit: "kg",
			setType: "working",
		});
		const wodId = await alice.mutation(api.wods.create, {
			name: "Grace",
			type: "forTime",
			movements: [{ name: "Clean and jerk" }],
		});
		await alice.mutation(api.wodResults.log, {
			wodId,
			sessionId: id,
			rxScaled: "rx",
			timeSeconds: 200,
		});
		// Finishing or cancelling twice is a no-op that returns null as well.
		for (let i = 0; i < 2; i++)
			expect(
				await alice.mutation(api.workoutSessions.finish, { id }),
			).toBeNull();
		const cancelled = await alice.mutation(api.workoutSessions.create, {});
		for (let i = 0; i < 2; i++)
			expect(
				await alice.mutation(api.workoutSessions.cancel, { id: cancelled }),
			).toBeNull();

		await expect(
			t
				.withIdentity({ subject: "bob" })
				.mutation(api.workoutSessions.remove, { id }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		expect(await alice.mutation(api.workoutSessions.remove, { id })).toBeNull();
		expect(await alice.query(api.workoutSessions.getById, { id })).toBeNull();
		expect(
			await t.run(async (ctx) => [
				...(await ctx.db.query("sets").collect()),
				...(await ctx.db.query("wodResults").collect()),
			]),
		).toEqual([]);
		expect(await alice.query(api.oneRepMaxes.listCurrentForUser, {})).toEqual(
			[],
		);
	});

	it("needs a signed-in caller", async () => {
		const t = convexTest(schema, modules);
		const alice = t.withIdentity({ subject: "alice" });
		const id = await alice.mutation(api.workoutSessions.create, {});
		for (const call of [
			() => t.query(api.workoutSessions.getActive, {}),
			() => t.query(api.workoutSessions.listRecent, {}),
			() => t.query(api.workoutSessions.getById, { id }),
			() => t.mutation(api.workoutSessions.create, {}),
			() =>
				t.mutation(api.workoutSessions.addExercise, {
					sessionId: id,
					exerciseId: bench,
				}),
			() => t.mutation(api.workoutSessions.finish, { id }),
			() => t.mutation(api.workoutSessions.cancel, { id }),
			() => t.mutation(api.workoutSessions.remove, { id }),
		])
			await expect(call()).rejects.toMatchObject({
				data: { code: "unauthenticated" },
			});
	});
});

describe("past session", () => {
	it("compares against the preceding match, never a later session", async () => {
		const athlete = convexTest(schema, modules).withIdentity({
			subject: "alice",
		});
		const first = await session(athlete, 0, { name: "Push" });
		await session(athlete, 1, { name: "Pull" });
		const middle = await session(athlete, 2, { name: "Push" });
		await session(athlete, 3, { name: "Push" });
		expect(
			await athlete.query(api.workoutSessions.previous, { id: first }),
		).toBeNull();
		expect(
			await athlete.query(api.workoutSessions.previous, { id: middle }),
		).toMatchObject({ date: start, sets: [{ sessionId: first }] });
	});
	it("repeats interleaved exercises in membership order with suggested seconds and loads, no warm-ups or performance", async () => {
		const athlete = convexTest(schema, modules).withIdentity({
			subject: "alice",
		});
		const id = await session(athlete, 0, {
			name: "Push",
			sets: [],
			end: "keep",
		});
		const plank = "shipped:exercise:plank";
		await athlete.mutation(api.workoutSessions.addExercise, {
			sessionId: id,
			exerciseId: plank,
		});
		for (const [exerciseId, setNumber, reps, weight, setType] of [
			[bench, 1, 6, 20, "warmup"],
			[plank, 1, 30, 0, "working"],
			[bench, 2, 5, 60, "working"],
			[plank, 2, 30, 0, "working"],
			[bench, 3, 5, 50, "drop"],
		] as const) {
			await athlete.mutation(api.sets.add, {
				sessionId: id,
				operationId: crypto.randomUUID(),
				exerciseId,
				setNumber,
				reps,
				weight,
				unit: "kg",
				setType,
			});
		}
		await athlete.mutation(api.workoutSessions.finish, { id });
		const result = await athlete.mutation(api.workoutSessions.repeat, { id });
		expect(result.existing).toBe(false);
		expect(
			await athlete.query(api.workoutSessions.getActive, {}),
		).toMatchObject({
			name: "Push",
			exercises: [
				{ exerciseId: plank, plannedSets: [{ reps: 35 }, { reps: 35 }] },
				{
					exerciseId: bench,
					plannedSets: [
						{ reps: 5, weight: 62.5 },
						{ reps: 5, weight: 50 },
					],
				},
			],
		});
		expect(
			await athlete.query(api.sets.listForSession, {
				sessionId: result.sessionId,
			}),
		).toEqual([]);
		expect(await athlete.mutation(api.workoutSessions.repeat, { id })).toEqual({
			...result,
			existing: true,
		});
		expect(
			await athlete.query(api.workoutSessions.listRecent, {}),
		).toHaveLength(2);
	});
	it("allows only the owner to rename or repeat and requires login for comparison", async () => {
		const t = convexTest(schema, modules);
		const athlete = t.withIdentity({ subject: "alice" });
		const id = await session(athlete, 0, { name: "Push" });
		for (const other of [t, t.withIdentity({ subject: "bob" })]) {
			await expect(
				other.mutation(api.workoutSessions.repeat, { id }),
			).rejects.toThrow();
			await expect(
				other.mutation(api.workoutSessions.rename, { id, name: "Pull" }),
			).rejects.toThrow();
		}
		await expect(
			t.query(api.workoutSessions.previous, { id }),
		).rejects.toThrow();
		await athlete.mutation(api.workoutSessions.rename, { id, name: "Upper" });
		expect(
			await athlete.query(api.workoutSessions.getById, { id }),
		).toMatchObject({ name: "Upper" });
	});
});

it.each([true, false])(
	"skips removed exercises and starts only if one remains (bench %s)",
	async (keepBench) => {
		const athlete = convexTest(schema, modules).withIdentity({
			subject: "alice",
		});
		const custom = await athlete.mutation(api.exercises.create, {
			name: "Paused press",
			muscleGroups: ["chest"],
			category: "compound",
			equipment: "barbell",
		});
		const id = await session(athlete, 1, {
			sets: keepBench ? [{ weight: 2000, reps: 5 }] : [],
			end: "keep",
		});
		await athlete.mutation(api.sets.add, {
			sessionId: id,
			exerciseId: custom,
			operationId: crypto.randomUUID(),
			setNumber: 1,
			reps: 5,
			weight: 25,
			unit: "kg",
			setType: "working",
		});
		await athlete.mutation(api.workoutSessions.finish, { id });
		await athlete.mutation(api.exercises.remove, { id: custom });
		const result = athlete.mutation(api.workoutSessions.repeat, { id });
		if (keepBench) {
			await expect(result).resolves.toMatchObject({ existing: false });
			// An increment above the load limit must keep the original target.
			expect(
				await athlete.query(api.workoutSessions.getActive, {}),
			).toMatchObject({
				exercises: [
					{ exerciseId: bench, plannedSets: [{ weight: 2000, reps: 5 }] },
				],
			});
		} else {
			await expect(result).rejects.toThrow();
			expect(await athlete.query(api.workoutSessions.getActive, {})).toBeNull();
		}
	},
);

it.each([
	[51, 0],
	[6, 501],
])(
	"rejects oversized repeats (%i exercises, %i targets) without starting",
	async (count, targets) => {
		const athlete = convexTest(schema, modules).withIdentity({
			subject: "alice",
		});
		const id = await athlete.run(async (ctx) => {
			const exercises = SHIPPED_EXERCISES.slice(0, count).map((e) => ({
				exerciseId: e._id,
				plannedSets: [],
			}));
			const id = await ctx.db.insert("workoutSessions", {
				userId: "alice",
				status: "completed",
				date: start,
				startTime: start,
				endTime: start + 60000,
				exercises,
			});
			for (let i = 0; i < targets; i++)
				await ctx.db.insert("sets", {
					userId: "alice",
					sessionId: id,
					exerciseId: exercises[i % count].exerciseId,
					setNumber: 1 + Math.floor(i / count),
					reps: 5,
					weight: 25,
					unit: "kg",
					setType: "drop",
					performanceVerified: true,
					loggedAt: start + i,
				});
			return id;
		});
		await expect(
			athlete.mutation(api.workoutSessions.repeat, { id }),
		).rejects.toMatchObject({ data: { code: "sessionTooLarge" } });
		expect(await athlete.query(api.workoutSessions.getActive, {})).toBeNull();
	},
);

describe("Strength Session plan caps (APP-2283)", () => {
	const exercises = SHIPPED_EXERCISES.slice(0, MAX_SESSION_EXERCISES + 1).map(
		(exercise) => exercise._id,
	);
	const fullPlan = Array.from({ length: 100 }, () => ({
		reps: 5,
		weight: 60,
	}));

	it("refuses an exercise past the session's exercise cap", async () => {
		const t = convexTest(schema, modules);
		const athlete = t.withIdentity({ subject: "alice" });
		expect(exercises).toHaveLength(MAX_SESSION_EXERCISES + 1);
		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		for (const exerciseId of exercises.slice(0, MAX_SESSION_EXERCISES))
			await athlete.mutation(api.workoutSessions.addExercise, {
				sessionId,
				exerciseId,
			});
		const last = exercises[MAX_SESSION_EXERCISES] ?? "";
		await expect(
			athlete.mutation(api.workoutSessions.addExercise, {
				sessionId,
				exerciseId: last,
			}),
		).rejects.toMatchObject({
			data: { code: "sessionTooLarge", field: "exercises" },
		});
		await expect(
			athlete.mutation(api.workoutSessions.planExercise, {
				sessionId,
				exerciseId: last,
				unit: "kg",
				plannedSets: [{ reps: 5, weight: 60 }],
			}),
		).rejects.toMatchObject({
			data: { code: "sessionTooLarge", field: "exercises" },
		});
		// Logging a Set for an exercise already in the session still works.
		await athlete.mutation(api.sets.add, {
			operationId: crypto.randomUUID(),
			sessionId,
			exerciseId: exercises[0] ?? "",
			setNumber: 1,
			reps: 5,
			weight: 60,
			unit: "kg",
			setType: "working",
		});
	});

	it("refuses a plan past the session's Planned Set cap", async () => {
		const t = convexTest(schema, modules);
		const athlete = t.withIdentity({ subject: "alice" });
		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		const plan = (exerciseId: string, plannedSets = fullPlan) =>
			athlete.mutation(api.workoutSessions.planExercise, {
				sessionId,
				exerciseId,
				unit: "kg",
				plannedSets,
			});
		const perExercise = fullPlan.length;
		const full = MAX_SESSION_PLANNED_SETS / perExercise;
		for (const exerciseId of exercises.slice(0, full)) await plan(exerciseId);
		await expect(
			plan(exercises[full] ?? "", [{ reps: 5, weight: 60 }]),
		).rejects.toMatchObject({
			data: { code: "sessionTooLarge", field: "plannedSets" },
		});
		// Replanning within the cap still works.
		await plan(exercises[0] ?? "", fullPlan.slice(0, 50));
		await plan(exercises[full] ?? "", fullPlan.slice(0, 50));
		const session = await athlete.query(api.workoutSessions.getById, {
			id: sessionId,
		});
		expect(
			session?.exercises?.reduce(
				(total, entry) => total + entry.plannedSets.length,
				0,
			),
		).toBe(MAX_SESSION_PLANNED_SETS);
	});

	it("keeps a session planned past the caps before them readable and writable", async () => {
		const t = convexTest(schema, modules);
		const athlete = t.withIdentity({ subject: "alice" });
		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		// The largest plan accepted before the caps: 90 exercises × 100 Sets.
		await t.run(async (ctx) => {
			await ctx.db.patch(sessionId, {
				exercises: exercises.slice(0, 90).map((exerciseId) => ({
					exerciseId,
					plannedSets: fullPlan.map((set) => ({
						...set,
						unit: "kg" as const,
						percentOfOneRepMax: null,
					})),
				})),
			});
		});
		const first = exercises[0] ?? "";
		// Replanning without growing the plan, and logging, still work.
		await athlete.mutation(api.workoutSessions.planExercise, {
			sessionId,
			exerciseId: first,
			unit: "kg",
			plannedSets: fullPlan.slice(0, 10),
		});
		await athlete.mutation(api.sets.add, {
			operationId: crypto.randomUUID(),
			sessionId,
			exerciseId: first,
			setNumber: 1,
			reps: 5,
			weight: 60,
			unit: "kg",
			setType: "working",
		});
		await expect(
			athlete.mutation(api.workoutSessions.planExercise, {
				sessionId,
				exerciseId: first,
				unit: "kg",
				plannedSets: fullPlan.slice(0, 11),
			}),
		).rejects.toMatchObject({
			data: { code: "sessionTooLarge", field: "plannedSets" },
		});
		await athlete.mutation(api.workoutSessions.finish, { id: sessionId });
		const session = await athlete.query(api.workoutSessions.getById, {
			id: sessionId,
		});
		expect(session?.exercises).toHaveLength(90);
		expect(
			await athlete.query(api.workoutSessions.listRecentFinished, {}),
		).toMatchObject([{ _id: sessionId, setCount: 1 }]);
	});
});
