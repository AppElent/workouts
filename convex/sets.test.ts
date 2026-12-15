/// <reference types="vite/client" />

import { calculateOneRepMax, suggestNextLoad } from "@foundry/core";
import { SHIPPED_EXERCISES } from "@foundry/core/exercises";
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");

it("keeps latest-set and best-estimate answers correct as history grows", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const exerciseId = SHIPPED_EXERCISES[0]._id;
	const sessionId = await t.run((ctx) =>
		ctx.db.insert("workoutSessions", {
			userId: "alice",
			status: "active",
			startTime: 1,
			date: 1,
		}),
	);
	const fields = {
		sessionId,
		exerciseId,
		setNumber: 1,
		reps: 5,
		weight: 60,
		unit: "kg" as const,
		setType: "working" as const,
	};
	const add = (weight: number) =>
		alice.mutation(api.sets.add, {
			...fields,
			weight,
			operationId: crypto.randomUUID(),
		});
	for (let i = 0; i < 10; i++) await add(60 + i);
	const best = await add(150);
	const latest = await add(80);
	expect(
		(await alice.query(api.sets.getLastForExercise, { exerciseId }))?._id,
	).toBe(latest);
	expect(
		await t
			.withIdentity({ subject: "bob" })
			.query(api.sets.getLastForExercise, { exerciseId }),
	).toBeNull();
	await alice.mutation(api.sets.update, { id: best, weight: 20 });
	const estimates = await alice.query(api.oneRepMaxes.listCurrentForUser, {});
	expect(estimates[0].value).toBe(calculateOneRepMax(80, 5).value);
	await alice.mutation(api.sets.remove, { id: latest });
	expect(
		(await alice.query(api.oneRepMaxes.listCurrentForUser, {}))[0].value,
	).toBe(calculateOneRepMax(69, 5).value);
});

it("orders historical performance by logged time and excludes only the requested current session", async () => {
	const t = convexTest(schema, modules);
	const exerciseId = SHIPPED_EXERCISES[0]._id;
	const seeded = await t.run(async (ctx) => {
		const older = await ctx.db.insert("workoutSessions", {
			userId: "alice",
			status: "completed",
			startTime: 1,
			date: 1,
		});
		const previous = await ctx.db.insert("workoutSessions", {
			userId: "alice",
			status: "completed",
			startTime: 2,
			date: 2,
		});
		const current = await ctx.db.insert("workoutSessions", {
			userId: "alice",
			status: "active",
			startTime: 3,
			date: 3,
		});
		const values = {
			userId: "alice",
			exerciseId,
			setNumber: 1,
			reps: 5,
			weight: 60,
			unit: "kg" as const,
			setType: "working" as const,
		};
		const previousSet = await ctx.db.insert("sets", {
			...values,
			sessionId: previous,
			loggedAt: 20,
		});
		const currentSet = await ctx.db.insert("sets", {
			...values,
			sessionId: current,
			loggedAt: 30,
		});
		// Imported older history may have a later creation time.
		await ctx.db.insert("sets", { ...values, sessionId: older, loggedAt: 10 });
		await ctx.db.insert("sets", {
			...values,
			userId: "bob",
			sessionId: older,
			loggedAt: 40,
		});
		return { current, currentSet, previousSet };
	});
	const alice = t.withIdentity({ subject: "alice" });
	expect(
		(await alice.query(api.sets.getLastForExercise, { exerciseId }))?._id,
	).toBe(seeded.currentSet);
	expect(
		(
			await alice.query(api.sets.getLastForExercise, {
				exerciseId,
				excludeSessionId: seeded.current,
			})
		)?._id,
	).toBe(seeded.previousSet);
});

async function noteSetup() {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const sessionId = await t.run((ctx) =>
		ctx.db.insert("workoutSessions", {
			userId: "alice",
			status: "active",
			startTime: 1,
			date: 1,
		}),
	);
	const add = (notes?: string, operationId: string = crypto.randomUUID()) =>
		alice.mutation(api.sets.add, {
			sessionId,
			exerciseId: SHIPPED_EXERCISES[0]._id,
			setNumber: 1,
			reps: 5,
			weight: 60,
			unit: "kg",
			setType: "working",
			operationId,
			...(notes === undefined ? {} : { notes }),
		});
	const read = (id: Awaited<ReturnType<typeof add>>) =>
		t.run((ctx) => ctx.db.get(id));
	return { alice, add, read };
}

it("saves a set's note trimmed, and none when it is empty", async () => {
	const { add, read } = await noteSetup();
	expect((await read(await add("  narrow grip\n")))?.notes).toBe("narrow grip");
	expect(await read(await add("  "))).not.toHaveProperty("notes");
	expect(await read(await add())).not.toHaveProperty("notes");
});

it("matches a retried log whether an empty note is sent or left out", async () => {
	const { add } = await noteSetup();
	const id = await add(undefined, "note-retry");
	expect(await add(" ", "note-retry")).toBe(id);
});

it("keeps a set's note when an update leaves it out, replaces it, and clears it", async () => {
	const { alice, add, read } = await noteSetup();
	const id = await add("narrow grip");
	await alice.mutation(api.sets.update, { id, reps: 6, rpe: null });
	expect(await read(id)).toMatchObject({ reps: 6, notes: "narrow grip" });
	await alice.mutation(api.sets.update, { id, notes: " paused " });
	expect(await read(id)).toMatchObject({ reps: 6, notes: "paused" });
	await alice.mutation(api.sets.update, { id, notes: "" });
	expect(await read(id)).not.toHaveProperty("notes");
});

it("refuses a note over 500 characters on log and update", async () => {
	const { alice, add, read } = await noteSetup();
	const full = "a".repeat(500);
	const id = await add(` ${full} `);
	expect((await read(id))?.notes).toBe(full);
	await expect(add(`${full}a`)).rejects.toThrow("tooLong");
	await expect(
		alice.mutation(api.sets.update, { id, notes: `${full}a` }),
	).rejects.toThrow("tooLong");
	expect((await read(id))?.notes).toBe(full);
});

it("gives a next-load suggestion the last two other sessions and the routine's switch", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const exerciseId = SHIPPED_EXERCISES[0]._id;
	const other = SHIPPED_EXERCISES[1]._id;
	const session = (
		date: number,
		plannedReps: number[] | null,
		extra: { routineId?: Id<"routines">; status?: "active" | "completed" } = {},
	) =>
		t.run((ctx) =>
			ctx.db.insert("workoutSessions", {
				userId: "alice",
				status: extra.status ?? "completed",
				startTime: date,
				date,
				...(extra.routineId ? { routineId: extra.routineId } : {}),
				...(plannedReps
					? {
							exercises: [
								{
									exerciseId,
									plannedSets: plannedReps.map((reps) => ({
										reps,
										weight: 60,
										unit: "kg" as const,
									})),
								},
							],
						}
					: {}),
			}),
		);
	const log = (
		sessionId: Id<"workoutSessions">,
		loggedAt: number,
		setNumber: number,
		reps: number,
		extra: { exerciseId?: string; rpe?: number; setType?: "warmup" } = {},
	) =>
		t.run((ctx) =>
			ctx.db.insert("sets", {
				userId: "alice",
				sessionId,
				exerciseId: extra.exerciseId ?? exerciseId,
				setNumber,
				reps,
				weight: 60,
				unit: "kg",
				setType: extra.setType ?? "working",
				performanceVerified: true,
				loggedAt,
				...(extra.rpe ? { rpe: extra.rpe } : {}),
			}),
		);
	const oldest = await session(1, [5]);
	await log(oldest, 10, 1, 5);
	const before = await session(100, [5, 5]);
	await log(before, 110, 1, 5);
	await log(before, 111, 2, 4);
	const last = await session(200, null);
	await log(last, 210, 1, 8, { setType: "warmup" });
	await log(last, 212, 3, 5, { rpe: 8 });
	await log(last, 211, 2, 5);
	await log(last, 213, 1, 9, { exerciseId: other });
	const routineId = await alice.mutation(api.routines.create, {
		name: "Push",
		exercises: [{ exerciseId, defaultSets: 2, defaultReps: 5 }],
	});
	const current = await session(300, [5, 5], { routineId, status: "active" });
	await log(current, 310, 1, 5);

	const history = await alice.query(api.sets.suggestionHistory, {
		exerciseId,
		sessionId: current,
	});
	expect(history).toEqual({
		enabled: true,
		sessions: [
			{
				sets: [
					{ weight: 60, unit: "kg", reps: 8, rpe: null, setType: "warmup" },
					{ weight: 60, unit: "kg", reps: 5, rpe: null, setType: "working" },
					{ weight: 60, unit: "kg", reps: 5, rpe: 8, setType: "working" },
				],
				targetReps: null,
			},
			{
				sets: [
					{ weight: 60, unit: "kg", reps: 5, rpe: null, setType: "working" },
					{ weight: 60, unit: "kg", reps: 4, rpe: null, setType: "working" },
				],
				targetReps: [5, 5],
			},
		],
	});

	await alice.mutation(api.routines.update, {
		id: routineId,
		name: "Push",
		exercises: [{ exerciseId, defaultSets: 2, defaultReps: 5 }],
		loadSuggestions: false,
	});
	expect(
		await alice.query(api.sets.suggestionHistory, {
			exerciseId,
			sessionId: current,
		}),
	).toEqual({ enabled: false, sessions: [] });

	// A deleted routine suggests, as Train now does.
	await alice.mutation(api.routines.remove, { id: routineId });
	expect(
		(
			await alice.query(api.sets.suggestionHistory, {
				exerciseId,
				sessionId: current,
			})
		).enabled,
	).toBe(true);

	await expect(
		t
			.withIdentity({ subject: "bob" })
			.query(api.sets.suggestionHistory, { exerciseId, sessionId: current }),
	).rejects.toThrow();
});

it("preserves the web target across retries and corrections", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const exerciseId = SHIPPED_EXERCISES[0]._id;
	const routineId = await alice.mutation(api.routines.create, {
		name: "Push",
		exercises: [{ exerciseId, defaultSets: 2, defaultReps: 5 }],
	});
	const start = () => alice.mutation(api.routines.startSession, { routineId });
	const sessionId = await start();
	await alice.mutation(api.workoutSessions.planExercise, {
		sessionId,
		exerciseId,
		unit: "kg",
		plannedSets: [5, 8].map((reps) => ({ weight: 60, reps })),
	});
	const values = {
		sessionId,
		exerciseId,
		weight: 60,
		reps: 5,
		unit: "kg" as const,
		setType: "working" as const,
	};
	await alice.mutation(api.sets.add, {
		...values,
		setNumber: 1,
		operationId: "phone-first",
		plannedReps: 5,
	});
	const web = {
		...values,
		setNumber: 2,
		operationId: "web-second",
		plannedReps: 8,
	};
	const id = await alice.mutation(api.sets.add, web);
	expect(await alice.mutation(api.sets.add, web)).toEqual(id);
	await expect(
		alice.mutation(api.sets.add, { ...web, plannedReps: 5 }),
	).rejects.toThrow();
	await alice.mutation(api.sets.update, { id, reps: 4 });
	await alice.mutation(api.workoutSessions.finish, { id: sessionId });
	const { sessions } = await alice.query(api.sets.suggestionHistory, {
		exerciseId,
		sessionId: await start(),
	});
	expect(sessions[0]).toMatchObject({
		targetReps: [5, 8],
		sets: [{ reps: 5 }, { reps: 4 }],
	});
});

it("judges next time against the planned reps a set stored", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const exerciseId = SHIPPED_EXERCISES[0]._id;
	const routineId = await alice.mutation(api.routines.create, {
		name: "Push",
		exercises: [{ exerciseId, defaultSets: 2, defaultReps: 5 }],
	});
	const start = () => alice.mutation(api.routines.startSession, { routineId });
	const first = await start();
	const log = (
		sessionId: Id<"workoutSessions">,
		setNumber: number,
		extra: { plannedReps?: number; setType?: "warmup" } = {},
	) =>
		alice.mutation(api.sets.add, {
			operationId: `${sessionId}-${setNumber}`,
			sessionId,
			exerciseId,
			setNumber,
			reps: 6,
			weight: 60,
			unit: "kg",
			setType: "working",
			...extra,
		});
	await log(first, 1, { plannedReps: 8 });
	await log(first, 2);
	await alice.mutation(api.workoutSessions.finish, { id: first });

	// A session with only a warm-up says nothing about the load, so it is skipped.
	const warmup = await start();
	await log(warmup, 1, { setType: "warmup" });
	await alice.mutation(api.workoutSessions.finish, { id: warmup });

	const { sessions } = await alice.query(api.sets.suggestionHistory, {
		exerciseId,
		sessionId: await start(),
	});
	// The second set stored no planned reps in a session whose first did: no plan.
	expect(sessions.map((session) => session.targetReps)).toEqual([[8, 0]]);
	await expect(log(first, 3, { plannedReps: -1 })).rejects.toThrow();
});

it("skips unverified routine targets but retains verified zero-rep attempts", async () => {
	const t = convexTest(schema, modules);
	const exerciseId = SHIPPED_EXERCISES[0]._id;
	const sessionId = await t.run(async (ctx) => {
		const session = (date: number) =>
			ctx.db.insert("workoutSessions", {
				userId: "alice",
				status: "completed",
				startTime: date,
				date,
			});
		const mixed = await session(1);
		const legacy = await session(2);
		const target = {
			userId: "alice",
			exerciseId,
			unit: "kg",
			weight: 60,
			reps: 5,
			setNumber: 1,
			setType: "working",
		} as const;
		await ctx.db.insert("sets", { ...target, sessionId: mixed, loggedAt: 1 });
		await ctx.db.insert("sets", {
			...target,
			sessionId: mixed,
			loggedAt: 2,
			setNumber: 2,
			performanceVerified: true,
			reps: 0,
			plannedReps: 5,
		});
		await ctx.db.insert("sets", { ...target, sessionId: legacy, loggedAt: 3 });
		return session(3);
	});
	const { sessions } = await t
		.withIdentity({ subject: "alice" })
		.query(api.sets.suggestionHistory, { exerciseId, sessionId });
	expect(sessions.map(({ sets }) => sets.map(({ reps }) => reps))).toEqual([
		[0],
	]);
});

it("builds next-load history from working sets only, by working-set position", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const exerciseId = SHIPPED_EXERCISES[0]._id;
	type Logged = [
		reps: number,
		setType: "working" | "drop" | "failure" | "warmup",
		weight: number,
		plannedReps?: number,
		verified?: boolean,
	];
	let day = 0;
	const sessionWith = async (plan: number[], sets: Logged[]) => {
		day += 1;
		const n = day;
		const sessionId = await t.run((ctx) =>
			ctx.db.insert("workoutSessions", {
				userId: "alice",
				status: "completed",
				startTime: n,
				date: n,
				exercises: [
					{
						exerciseId,
						plannedSets: plan.map((reps) => ({
							reps,
							weight: 60,
							unit: "kg" as const,
							percentOfOneRepMax: null,
						})),
					},
				],
			}),
		);
		for (const [
			index,
			[reps, setType, weight, plannedReps, verified = true],
		] of sets.entries())
			await t.run((ctx) =>
				ctx.db.insert("sets", {
					userId: "alice",
					sessionId,
					exerciseId,
					setNumber: index + 1,
					reps,
					weight,
					unit: "kg",
					setType,
					...(plannedReps === undefined ? {} : { plannedReps }),
					...(verified ? { performanceVerified: true } : {}),
					loggedAt: n * 100 + index,
				}),
			);
		return sessionId;
	};
	const suggest = async () => {
		const sessionId = await sessionWith([], []);
		const { sessions } = await alice.query(api.sets.suggestionHistory, {
			exerciseId,
			sessionId,
		});
		return {
			targets: sessions.map((session) => session.targetReps),
			suggestion: suggestNextLoad({
				last: sessions[0] ?? null,
				before: sessions[1] ?? null,
				timed: false,
				bodyweight: false,
				stepKg: 2.5,
			}),
		};
	};

	// Logged before planned reps were stored: the Planned Sets map onto the
	// sets that are not warm-ups, as the app maps them, and only working sets
	// are judged. The drop set took the planned 8, so the last 5 was planned at 3.
	await sessionWith(
		[5, 8, 3],
		[
			[5, "working", 60],
			[8, "drop", 40],
			[5, "working", 60],
		],
	);
	let result = await suggest();
	expect(result.targets[0]).toEqual([5, 3]);
	expect(result.suggestion?.kind).toBe("increase");

	// A session with only a drop set is skipped, so it hides nothing before it.
	await sessionWith([5], [[12, "drop", 40]]);
	result = await suggest();
	expect(result.targets[0]).toEqual([5, 3]);
	expect(result.suggestion?.sets[0]?.weight).toBe(62.5);

	// Stored planned reps win: the second working set was planned at 8 and missed.
	await sessionWith(
		[5, 3, 8],
		[
			[5, "working", 60, 5],
			[8, "drop", 40, 3],
			[5, "working", 60, 8],
		],
	);
	result = await suggest();
	expect(result.targets[0]).toEqual([5, 8]);
	expect(result.suggestion?.kind).toBe("hold");

	// Once a session stores planned reps, a set without them came from no plan.
	await sessionWith(
		[12, 10, 8],
		[
			[12, "working", 60, 12],
			[12, "working", 60],
			[10, "working", 60, 10],
			[8, "working", 60, 8],
		],
	);
	result = await suggest();
	expect(result.targets[0]).toEqual([12, 0, 10, 8]);

	// The legacy row occupies slot one, but neither its reps nor its stored
	// target are evidence. The verified five missed slot two's eight.
	await sessionWith(
		[5, 8],
		[
			[10, "warmup", 20],
			[5, "working", 80, 3, false],
			[5, "working", 60],
		],
	);
	result = await suggest();
	expect(result.targets[0]).toEqual([8]);
	expect(result.suggestion).toEqual({
		kind: "hold",
		unit: "kg",
		sets: [{ weight: 60, reps: 8 }],
	});
});

it("returns sets and log results in their stored shape, with and without optional fields", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const exerciseId = SHIPPED_EXERCISES[0]._id;
	const sessionId = await alice.mutation(api.workoutSessions.create, {});
	const base = {
		sessionId,
		exerciseId,
		setNumber: 1,
		reps: 5,
		weight: 60,
		unit: "kg" as const,
		setType: "working" as const,
	};
	const full = { rpe: 8.5, notes: "Paused" };
	const id = await alice.mutation(api.sets.add, {
		...base,
		...full,
		operationId: "full",
	});
	// A set from before references and verification were stored.
	const legacyId = await t.run((ctx) =>
		ctx.db.insert("sets", {
			...base,
			userId: "alice",
			setNumber: 2,
			loggedAt: 1,
		}),
	);
	const sets = await alice.query(api.sets.listForSession, { sessionId });
	expect(sets).toEqual([
		{
			...base,
			...full,
			_id: id,
			_creationTime: expect.any(Number),
			userId: "alice",
			loggedAt: expect.any(Number),
			performanceVerified: true,
			referenceKind: "calculated",
			referenceValueKg: expect.any(Number),
		},
		{
			...base,
			_id: legacyId,
			_creationTime: expect.any(Number),
			userId: "alice",
			setNumber: 2,
			loggedAt: 1,
		},
	]);
	expect(
		await alice.query(api.sets.getLastForExercise, { exerciseId }),
	).toEqual(sets[0]);

	const result = (operationId: string) =>
		alice.query(api.sets.getLogResult, { operationId });
	expect(await result("unknown")).toBeNull();
	expect(await result("full")).toEqual({ setId: id, status: "saved" });
	expect(await alice.mutation(api.sets.update, { id, reps: 6 })).toBeNull();
	expect(await alice.mutation(api.sets.remove, { id })).toBeNull();
	expect(await result("full")).toEqual({ setId: id, status: "removed" });

	for (const call of [
		() => t.query(api.sets.listForSession, { sessionId }),
		() => t.query(api.sets.getLastForExercise, { exerciseId }),
		() => t.query(api.sets.getLogResult, { operationId: "full" }),
		() => t.mutation(api.sets.add, { ...base, operationId: "signed-out" }),
		() => t.mutation(api.sets.update, { id: legacyId, reps: 6 }),
		() => t.mutation(api.sets.remove, { id: legacyId }),
	])
		await expect(call()).rejects.toMatchObject({
			data: { code: "unauthenticated" },
		});
});
