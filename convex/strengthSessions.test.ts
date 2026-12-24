/// <reference types="vite/client" />

import type { FunctionArgs } from "convex/server";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { readStrengthReferences } from "./lib/strengthReferences";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const exerciseId = "shipped:exercise:barbell-bench-press";

type Athlete = ReturnType<ReturnType<typeof convexTest>["withIdentity"]>;
type SetInput = Omit<FunctionArgs<typeof api.sets.add>, "operationId"> & {
	operationId?: string;
};

/** Logs a Set under a fresh operation id unless the test names one. */
const logSet = (athlete: Athlete, values: SetInput) =>
	athlete.mutation(api.sets.add, {
		operationId: crypto.randomUUID(),
		...values,
	});

const references = (t: ReturnType<typeof convexTest>, id = exerciseId) =>
	t.run((ctx) => readStrengthReferences(ctx, "alice", id));

describe("strength sessions", () => {
	it("returns a definitive rejection when a drafted personal exercise is deleted", async () => {
		const athlete = convexTest(schema, modules).withIdentity({
			subject: "alice",
		});
		const personal = await athlete.mutation(api.exercises.create, {
			name: "Personal lift",
			muscleGroups: [],
			category: "compound",
			equipment: "barbell",
		});
		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		await athlete.mutation(api.workoutSessions.addExercise, {
			sessionId,
			exerciseId: personal,
		});
		await athlete.mutation(api.exercises.remove, { id: personal });
		await expect(
			logSet(athlete, {
				operationId: "deleted-exercise",
				sessionId,
				exerciseId: personal,
				setNumber: 1,
				reps: 5,
				weight: 60,
				unit: "kg",
				setType: "working",
			}),
		).rejects.toMatchObject({
			data: { code: "notFound", field: "exerciseId" },
		});
		expect(
			await athlete.query(api.sets.getLogResult, {
				operationId: "deleted-exercise",
			}),
		).toBeNull();
		expect(await athlete.query(api.sets.listForSession, { sessionId })).toEqual(
			[],
		);
	});
	it("rejects invalid prescriptions before creating targets and merges repeated exercises in order", async () => {
		const t = convexTest(schema, modules);
		const athlete = t.withIdentity({ subject: "alice" });
		await expect(
			athlete.mutation(api.routines.create, {
				name: "Invalid",
				exercises: [{ exerciseId, defaultSets: 1000000, defaultReps: 8 }],
			}),
		).rejects.toThrow();
		await expect(
			athlete.mutation(api.routines.create, {
				name: "Invalid",
				exercises: [{ exerciseId, defaultSets: 2.5, defaultReps: 8 }],
			}),
		).rejects.toThrow();
		// Routines saved before duplicate validation can still be started.
		const routineId = await t.run((ctx) =>
			ctx.db.insert("routines", {
				userId: "alice",
				name: "Repeat",
				exercises: [
					{ exerciseId, defaultSets: 2, defaultReps: 8 },
					{ exerciseId, defaultSets: 1, defaultReps: 5 },
				],
			}),
		);
		const id = await athlete.mutation(api.routines.startSession, { routineId });
		const session = await athlete.query(api.workoutSessions.getById, { id });
		expect(session?.exercises).toHaveLength(1);
		expect(session?.exercises?.[0]?.plannedSets.map((set) => set.reps)).toEqual(
			[8, 8, 5],
		);
	});
	it("rejects fractional reps, invalid numbering and effort outside half steps", async () => {
		const athlete = convexTest(schema, modules).withIdentity({
			subject: "alice",
		});
		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		const input = {
			sessionId,
			exerciseId,
			setNumber: 1,
			reps: 8,
			weight: 60,
			unit: "kg" as const,
			setType: "working" as const,
		};
		await expect(logSet(athlete, { ...input, reps: 2.5 })).rejects.toThrow();
		await expect(logSet(athlete, { ...input, setNumber: 0 })).rejects.toThrow();
		await expect(logSet(athlete, { ...input, rpe: 7.3 })).rejects.toThrow();
		expect(await athlete.query(api.sets.listForSession, { sessionId })).toEqual(
			[],
		);
	});
	it("keeps concurrent start attempts to one active session", async () => {
		const athlete = convexTest(schema, modules).withIdentity({
			subject: "alice",
		});
		const results = await Promise.allSettled([
			athlete.mutation(api.workoutSessions.create, {}),
			athlete.mutation(api.workoutSessions.create, {}),
		]);
		expect(
			results.filter((result) => result.status === "fulfilled"),
		).toHaveLength(1);
		expect(
			await athlete.query(api.workoutSessions.listRecent, {}),
		).toHaveLength(1);
	});

	it("preserves the hosted prescription as planned work for participants", async () => {
		const t = convexTest(schema, modules);
		const host = t.withIdentity({ subject: "host" });
		const athlete = t.withIdentity({ subject: "athlete" });
		const hostedId = await host.mutation(api.hostedWorkouts.createDraft, {
			title: "Hosted strength",
			hostParticipation: "hostOnly",
			template: {
				strengthBlocks: [
					{
						blockId: "squat",
						exerciseId,
						exerciseName: "Bench",
						defaultSets: 3,
						defaultReps: 8,
						defaultWeight: 60,
					},
				],
				wodBlocks: [],
			},
		});
		await host.mutation(api.hostedWorkouts.open, { id: hostedId });
		const hosted = await host.query(api.hostedWorkouts.getMine, {
			id: hostedId,
		});
		if (!hosted) throw new Error("Hosted workout missing");
		const sessionId = await athlete.mutation(
			api.hostedWorkoutParticipants.join,
			{ token: hosted.hosted.joinToken },
		);
		expect(await athlete.query(api.sets.listForSession, { sessionId })).toEqual(
			[],
		);
		expect(
			(await athlete.query(api.workoutSessions.getById, { id: sessionId }))
				?.exercises,
		).toMatchObject([
			{ exerciseId, plannedSets: [{ reps: 8 }, { reps: 8 }, { reps: 8 }] },
		]);
		expect(
			await athlete.query(api.hostedWorkoutParticipants.getBySession, {
				sessionId,
			}),
		).not.toBeNull();
		await host.mutation(api.hostedWorkouts.close, { id: hostedId });
		expect(
			(await athlete.query(api.workoutSessions.getById, { id: sessionId }))
				?.status,
		).toBe("cancelled");
		expect(
			(await athlete.query(api.activities.list, { sport: "strength" })).items,
		).toEqual([]);
	});

	it("requires acknowledgement of unfinished targets, keeps cancellation logs and rejects late logging", async () => {
		const athlete = convexTest(schema, modules).withIdentity({
			subject: "alice",
		});
		const routineId = await athlete.mutation(api.routines.create, {
			name: "Plan",
			exercises: [{ exerciseId, defaultSets: 3, defaultReps: 8 }],
		});
		const sessionId = await athlete.mutation(api.routines.startSession, {
			routineId,
		});
		await expect(
			athlete.mutation(api.workoutSessions.finish, { id: sessionId }),
		).rejects.toMatchObject({ data: { code: "emptySession" } });
		await logSet(athlete, {
			sessionId,
			exerciseId,
			setNumber: 1,
			reps: 8,
			weight: 60,
			unit: "kg",
			setType: "working",
		});
		await athlete.mutation(api.workoutSessions.finish, { id: sessionId });
		const next = await athlete.mutation(api.workoutSessions.create, {});
		await logSet(athlete, {
			sessionId: next,
			exerciseId,
			setNumber: 1,
			reps: 8,
			weight: 60,
			unit: "kg",
			setType: "working",
		});
		await athlete.mutation(api.workoutSessions.cancel, { id: next });
		expect(
			await athlete.query(api.sets.listForSession, { sessionId: next }),
		).toHaveLength(1);
		expect(
			(
				await athlete.query(api.activities.list, { sport: "strength" })
			).items.map((item) => item.id),
		).toEqual([sessionId]);
		await expect(
			logSet(athlete, {
				sessionId: next,
				exerciseId,
				setNumber: 2,
				reps: 8,
				weight: 60,
				unit: "kg",
				setType: "working",
			}),
		).rejects.toMatchObject({ data: { code: "sessionEnded" } });
	});

	it("preserves legacy history without treating it or bodyweight load as measured evidence", async () => {
		const t = convexTest(schema, modules);
		const athlete = t.withIdentity({ subject: "alice" });
		const legacy = await t.run(async (ctx) => {
			const sessionId = await ctx.db.insert("workoutSessions", {
				userId: "alice",
				date: 1,
				startTime: 1,
				status: "completed",
			});
			await ctx.db.insert("sets", {
				userId: "alice",
				sessionId,
				exerciseId,
				setNumber: 1,
				reps: 1,
				weight: 300,
				unit: "kg",
				setType: "working",
				loggedAt: 1,
			});
			await ctx.db.insert("oneRepMaxes", {
				userId: "alice",
				exerciseId,
				value: 300,
				unit: "kg",
				date: 1,
				source: "actual",
			});
			return sessionId;
		});
		expect((await references(t)).measured).toBeNull();
		expect(
			await athlete.query(api.oneRepMaxes.getCurrentForExercise, {
				exerciseId,
			}),
		).toBeNull();
		expect(await athlete.query(api.oneRepMaxes.listCurrentForUser, {})).toEqual(
			[],
		);
		expect(
			await athlete.query(api.oneRepMaxes.listForExercise, { exerciseId }),
		).toMatchObject([{ value: 300, source: "actual" }]);
		expect(
			await athlete.query(api.sets.listForSession, { sessionId: legacy }),
		).toMatchObject([{ weight: 300, reps: 1, loggedAt: 1 }]);
		const bodyweight = "shipped:exercise:bodyweight-squat";
		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		const values = {
			sessionId,
			exerciseId: bodyweight,
			setNumber: 1,
			reps: 8,
			weight: 0,
			unit: "kg" as const,
			setType: "working" as const,
		};
		await logSet(athlete, values);
		await logSet(athlete, {
			...values,
			setNumber: 2,
			reps: 1,
			weight: 20,
		});
		expect(await references(t, bodyweight)).toMatchObject({
			measured: null,
			estimated: null,
		});
	});

	it("clears saved effort explicitly", async () => {
		const athlete = convexTest(schema, modules).withIdentity({
			subject: "alice",
		});
		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		const id = await logSet(athlete, {
			sessionId,
			exerciseId,
			setNumber: 1,
			reps: 8,
			weight: 60,
			unit: "kg",
			setType: "working",
			rpe: 7.5,
		});
		await athlete.mutation(api.sets.update, { id, rpe: null });
		const sets = await athlete.query(api.sets.listForSession, { sessionId });
		expect(sets).toHaveLength(1);
		expect(sets[0]).toMatchObject({
			reps: 8,
			weight: 60,
			unit: "kg",
			setType: "working",
		});
		expect(sets[0]?.rpe).toBeUndefined();
	});

	it("freezes reference values and provenance for a session even after correcting or removing the source", async () => {
		const t = convexTest(schema, modules);
		const athlete = t.withIdentity({ subject: "alice" });
		const first = await athlete.mutation(api.workoutSessions.create, {});
		const sourceSetId = await logSet(athlete, {
			sessionId: first,
			exerciseId,
			setNumber: 1,
			reps: 1,
			weight: 100,
			unit: "kg",
			setType: "working",
		});
		await athlete.mutation(api.workoutSessions.finish, { id: first });
		const routineId = await athlete.mutation(api.routines.create, {
			name: "Snapshot",
			exercises: [{ exerciseId, defaultSets: 1, defaultReps: 8 }],
		});
		const second = await athlete.mutation(api.routines.startSession, {
			routineId,
		});
		expect(
			(await athlete.query(api.workoutSessions.getById, { id: second }))
				?.exercises?.[0]?.references,
		).toMatchObject({
			measured: {
				value: 100,
				sourceSetId,
				performance: { weight: 100, reps: 1, unit: "kg" },
			},
		});
		await athlete.mutation(api.sets.update, { id: sourceSetId, weight: 110 });
		await athlete.mutation(api.sets.remove, { id: sourceSetId });
		expect((await references(t)).measured).toBeNull();
		expect(
			(await athlete.query(api.workoutSessions.getById, { id: second }))
				?.exercises?.[0]?.references,
		).toMatchObject({
			measured: {
				value: 100,
				sourceSetId,
				performance: { weight: 100, reps: 1, unit: "kg" },
			},
		});
		await athlete.mutation(api.workoutSessions.cancel, { id: second });
		const third = await athlete.mutation(api.routines.startSession, {
			routineId,
		});
		expect(
			(await athlete.query(api.workoutSessions.getById, { id: third }))
				?.exercises?.[0]?.references,
		).toMatchObject({ measured: null, estimated: null });
	});

	it("keeps sourced measured, estimated and manual references independent and normalizes units", async () => {
		const t = convexTest(schema, modules);
		const athlete = t.withIdentity({ subject: "alice" });
		await athlete.mutation(api.oneRepMaxes.addManual, {
			exerciseId,
			value: 90,
			unit: "kg",
		});
		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		const log = {
			sessionId,
			exerciseId,
			setNumber: 1,
			reps: 1,
			weight: 100,
			unit: "kg" as const,
			setType: "warmup" as const,
		};
		const singleId = await logSet(athlete, log);
		const multiId = await logSet(athlete, {
			...log,
			setNumber: 2,
			reps: 5,
			weight: 90,
			setType: "drop",
		});
		await logSet(athlete, {
			...log,
			setNumber: 3,
			weight: 200,
			unit: "lbs",
			setType: "failure",
		});
		await logSet(athlete, {
			...log,
			setNumber: 4,
			weight: 200,
			reps: 0,
		});
		await athlete.mutation(api.workoutSessions.cancel, { id: sessionId });
		const sets = await athlete.query(api.sets.listForSession, { sessionId });
		expect(await references(t)).toMatchObject({
			measured: {
				value: 100,
				unit: "kg",
				sourceSetId: singleId,
				date: sets[0]?.loggedAt,
			},
			estimated: {
				value: 105,
				unit: "kg",
				sourceSetId: multiId,
				date: sets[1]?.loggedAt,
				formula: "epley",
			},
			manual: { value: 90, unit: "kg", source: "manual" },
		});
		await athlete.mutation(api.sets.update, { id: singleId, weight: 80 });
		expect((await references(t)).measured).toMatchObject({
			value: 200,
			unit: "lbs",
		});
		await athlete.mutation(api.sets.remove, { id: multiId });
		expect((await references(t)).estimated).toBeNull();
	});

	it("recovers an acknowledged Log after ending or deleting without duplicating performance", async () => {
		const t = convexTest(schema, modules);
		const athlete = t.withIdentity({ subject: "alice" });
		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		const input = {
			sessionId,
			exerciseId,
			operationId: "device-log-1",
			setNumber: 1,
			reps: 5,
			weight: 70,
			unit: "kg" as const,
			setType: "working" as const,
		};
		const id = await logSet(athlete, input);
		expect(await logSet(athlete, input)).toBe(id);
		await expect(
			logSet(athlete, { ...input, weight: 80 }),
		).rejects.toMatchObject({ data: { code: "operationConflict" } });
		expect(
			await t
				.withIdentity({ subject: "bob" })
				.query(api.sets.getLogResult, { operationId: input.operationId }),
		).toBeNull();
		await athlete.mutation(api.workoutSessions.finish, { id: sessionId });
		expect(await logSet(athlete, input)).toBe(id);
		await expect(
			logSet(athlete, { ...input, operationId: "another-log" }),
		).rejects.toMatchObject({ data: { code: "sessionEnded" } });
		await athlete.mutation(api.sets.remove, { id });
		expect(
			await athlete.query(api.sets.getLogResult, {
				operationId: input.operationId,
			}),
		).toMatchObject({ setId: id, status: "removed" });
		expect(await logSet(athlete, input)).toBe(id);
		expect(await athlete.query(api.sets.listForSession, { sessionId })).toEqual(
			[],
		);
	});

	it("persists exercise order before logging and records only an explicit Log", async () => {
		const t = convexTest(schema, modules);
		const athlete = t.withIdentity({ subject: "alice" });
		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		const squat = "shipped:exercise:barbell-back-squat";
		await athlete.mutation(api.workoutSessions.addExercise, {
			sessionId,
			exerciseId,
		});
		await athlete.mutation(api.workoutSessions.addExercise, {
			sessionId,
			exerciseId: squat,
		});
		await athlete.mutation(api.workoutSessions.addExercise, {
			sessionId,
			exerciseId,
		});
		expect(
			(
				await athlete.query(api.workoutSessions.getById, { id: sessionId })
			)?.exercises?.map((exercise) => exercise.exerciseId),
		).toEqual([exerciseId, squat]);
		expect(await athlete.query(api.sets.listForSession, { sessionId })).toEqual(
			[],
		);
		await logSet(athlete, {
			sessionId,
			exerciseId,
			setNumber: 1,
			reps: 8,
			weight: 60,
			unit: "kg",
			setType: "working",
		});
		expect(
			await athlete.query(api.sets.listForSession, { sessionId }),
		).toMatchObject([{ reps: 8, weight: 60 }]);
		await expect(
			t
				.withIdentity({ subject: "bob" })
				.mutation(api.workoutSessions.addExercise, { sessionId, exerciseId }),
		).rejects.toMatchObject({ data: { code: "notFound" } });
	});

	it("starts a three-by-eight Routine as targets with no performed Sets", async () => {
		const athlete = convexTest(schema, modules).withIdentity({
			subject: "alice",
		});
		const routineId = await athlete.mutation(api.routines.create, {
			name: "Three by eight",
			exercises: [
				{
					exerciseId,
					defaultSets: 3,
					defaultReps: 8,
					defaultWeight: 60,
				},
			],
		});
		const sessionId = await athlete.mutation(api.routines.startSession, {
			routineId,
		});
		expect(await athlete.query(api.sets.listForSession, { sessionId })).toEqual(
			[],
		);
		expect(
			await athlete.query(api.workoutSessions.getById, { id: sessionId }),
		).toMatchObject({
			name: "Three by eight",
			exercises: [
				{
					exerciseId,
					plannedSets: [
						{ reps: 8, weight: 60, unit: "kg", percentOfOneRepMax: null },
						{ reps: 8, weight: 60, unit: "kg", percentOfOneRepMax: null },
						{ reps: 8, weight: 60, unit: "kg", percentOfOneRepMax: null },
					],
				},
			],
		});
	});
});

describe("Train now: a session for one exercise", () => {
	const athleteOf = () =>
		convexTest(schema, modules).withIdentity({ subject: "alice" });

	it("names the session after the exercise and starts with it, unplanned without history", async () => {
		const athlete = athleteOf();
		const id = await athlete.mutation(api.workoutSessions.create, {
			exerciseId,
		});
		const session = await athlete.query(api.workoutSessions.getById, { id });
		expect(session?.status).toBe("active");
		expect(session?.name).toBe("Barbell Bench Press");
		expect(session?.exercises).toEqual([
			expect.objectContaining({ exerciseId, plannedSets: [] }),
		]);
	});

	it("keeps a given name and plans last time's working sets in order", async () => {
		const athlete = athleteOf();
		const earlier = await athlete.mutation(api.workoutSessions.create, {});
		for (const [setNumber, reps, weight, setType] of [
			[1, 10, 40, "warmup"],
			[3, 3, 90, "working"],
			[2, 5, 80, "working"],
			[4, 8, 60, "drop"],
		] as const)
			await logSet(athlete, {
				sessionId: earlier,
				exerciseId,
				setNumber,
				reps,
				weight,
				unit: "kg",
				setType,
			});
		await athlete.mutation(api.workoutSessions.finish, { id: earlier });

		const id = await athlete.mutation(api.workoutSessions.create, {
			exerciseId,
			name: "Bankdrukken",
		});
		const session = await athlete.query(api.workoutSessions.getById, { id });
		expect(session?.name).toBe("Bankdrukken");
		expect(session?.exercises?.[0]?.plannedSets).toEqual([
			{ reps: 5, weight: 80, unit: "kg", percentOfOneRepMax: null },
			{ reps: 3, weight: 90, unit: "kg", percentOfOneRepMax: null },
			{ reps: 8, weight: 60, unit: "kg", percentOfOneRepMax: null },
		]);
		expect(session?.exercises?.[0]?.references).toBeDefined();
	});

	it("plans a personal exercise from its latest session, in its own unit", async () => {
		const athlete = athleteOf();
		const personal = await athlete.mutation(api.exercises.create, {
			name: "Safety bar squat",
			muscleGroups: [],
			category: "compound",
			equipment: "barbell",
		});
		for (const weight of [135, 185]) {
			const sessionId = await athlete.mutation(api.workoutSessions.create, {});
			await logSet(athlete, {
				sessionId,
				exerciseId: personal,
				setNumber: 1,
				reps: 5,
				weight,
				unit: "lbs",
				setType: "working",
			});
			await athlete.mutation(api.workoutSessions.finish, { id: sessionId });
		}
		const id = await athlete.mutation(api.workoutSessions.create, {
			exerciseId: personal,
		});
		const session = await athlete.query(api.workoutSessions.getById, { id });
		expect(session?.name).toBe("Safety bar squat");
		expect(session?.exercises?.[0]?.plannedSets).toEqual([
			{ reps: 5, weight: 185, unit: "lbs", percentOfOneRepMax: null },
		]);
	});

	it("plans from the session Last time compares with, not a later one of another name", async () => {
		const athlete = athleteOf();
		const logOne = async (name: string, reps: number) => {
			const sessionId = await athlete.mutation(api.workoutSessions.create, {
				name,
			});
			await logSet(athlete, {
				sessionId,
				exerciseId,
				setNumber: 1,
				reps,
				weight: 60,
				unit: "kg",
				setType: "working",
			});
			await athlete.mutation(api.workoutSessions.finish, { id: sessionId });
		};
		// Last Train now of the exercise, then a heavy single in a push day.
		await logOne("Barbell Bench Press", 5);
		await logOne("Push day", 1);

		const id = await athlete.mutation(api.workoutSessions.create, {
			exerciseId,
		});
		const session = await athlete.query(api.workoutSessions.getById, { id });
		expect(session?.exercises?.[0]?.plannedSets).toEqual([
			{ reps: 5, weight: 60, unit: "kg", percentOfOneRepMax: null },
		]);
	});

	it("falls back to the latest session when the same-name one logged only warm-ups", async () => {
		const athlete = athleteOf();
		const logOne = async (
			name: string,
			reps: number,
			setType: "warmup" | "working",
		) => {
			const sessionId = await athlete.mutation(api.workoutSessions.create, {
				name,
			});
			await logSet(athlete, {
				sessionId,
				exerciseId,
				setNumber: 1,
				reps,
				weight: 40,
				unit: "kg",
				setType,
			});
			await athlete.mutation(api.workoutSessions.finish, { id: sessionId });
		};
		await logOne("Push day", 4, "working");
		await logOne("Barbell Bench Press", 10, "warmup");

		const id = await athlete.mutation(api.workoutSessions.create, {
			exerciseId,
		});
		const session = await athlete.query(api.workoutSessions.getById, { id });
		expect(session?.exercises?.[0]?.plannedSets).toEqual([
			{ reps: 4, weight: 40, unit: "kg", percentOfOneRepMax: null },
		]);
	});

	it("plans an exercise it adds to an active session from last time", async () => {
		const athlete = athleteOf();
		const earlier = await athlete.mutation(api.workoutSessions.create, {});
		await logSet(athlete, {
			sessionId: earlier,
			exerciseId,
			setNumber: 1,
			reps: 6,
			weight: 70,
			unit: "kg",
			setType: "working",
		});
		await athlete.mutation(api.workoutSessions.finish, { id: earlier });
		const squat = "shipped:exercise:barbell-back-squat";

		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		await athlete.mutation(api.workoutSessions.addExercise, {
			sessionId,
			exerciseId: squat,
		});
		await athlete.mutation(api.workoutSessions.addExercise, {
			sessionId,
			exerciseId,
			planFromLastTime: true,
		});
		// Already in the session: its plan stays as it is.
		await athlete.mutation(api.workoutSessions.planExercise, {
			sessionId,
			exerciseId,
			unit: "kg",
			plannedSets: [{ reps: 3, weight: 80 }],
		});
		await athlete.mutation(api.workoutSessions.addExercise, {
			sessionId,
			exerciseId,
			planFromLastTime: true,
		});
		const session = await athlete.query(api.workoutSessions.getById, {
			id: sessionId,
		});
		expect(session?.exercises).toEqual([
			expect.objectContaining({ exerciseId: squat, plannedSets: [] }),
			expect.objectContaining({
				exerciseId,
				plannedSets: [
					expect.objectContaining({ reps: 3, weight: 80, unit: "kg" }),
				],
			}),
		]);
	});

	it("plans the added exercise from last time before anything replans it", async () => {
		const athlete = athleteOf();
		const earlier = await athlete.mutation(api.workoutSessions.create, {});
		await logSet(athlete, {
			sessionId: earlier,
			exerciseId,
			setNumber: 1,
			reps: 6,
			weight: 70,
			unit: "kg",
			setType: "working",
		});
		await athlete.mutation(api.workoutSessions.finish, { id: earlier });
		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		await athlete.mutation(api.workoutSessions.addExercise, {
			sessionId,
			exerciseId,
			planFromLastTime: true,
		});
		const session = await athlete.query(api.workoutSessions.getById, {
			id: sessionId,
		});
		expect(session?.exercises?.[0]?.plannedSets).toEqual([
			{ reps: 6, weight: 70, unit: "kg", percentOfOneRepMax: null },
		]);
	});

	it("refuses while another session is active, and an unknown exercise", async () => {
		const athlete = athleteOf();
		await expect(
			athlete.mutation(api.workoutSessions.create, {
				exerciseId: "shipped:exercise:nope",
			}),
		).rejects.toMatchObject({ data: { code: "notFound" } });
		await athlete.mutation(api.workoutSessions.create, {});
		await expect(
			athlete.mutation(api.workoutSessions.create, { exerciseId }),
		).rejects.toMatchObject({ data: { code: "activeSessionExists" } });
	});
});
