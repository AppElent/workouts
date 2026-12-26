/// <reference types="vite/client" />

import { pastRecord } from "@foundry/core";
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const exerciseId = "shipped:exercise:barbell-bench-press";

it("lists a Strength Session with its Sets, volume and new records (APP-1225)", async () => {
	const athlete = convexTest(schema, modules).withIdentity({
		subject: "alice",
	});
	const routineId = await athlete.mutation(api.routines.create, {
		name: "Push A",
		exercises: [{ exerciseId, defaultSets: 2, defaultReps: 5 }],
	});
	const session = async (weight: number) => {
		const sessionId = await athlete.mutation(api.routines.startSession, {
			routineId,
		});
		for (const [index, setType] of (
			["warmup", "working", "working"] as const
		).entries())
			await athlete.mutation(api.sets.add, {
				operationId: crypto.randomUUID(),
				sessionId,
				exerciseId,
				setNumber: index + 1,
				reps: 5,
				weight: setType === "warmup" ? 40 : weight,
				unit: "kg",
				setType,
			});
		await athlete.mutation(api.workoutSessions.finish, { id: sessionId });
		return sessionId;
	};
	const first = await session(60);
	const second = await session(70);
	const { items } = await athlete.query(api.activities.list, {
		sport: "strength",
		work: true,
	});
	expect(
		items.map(({ id, setCount, volumeKg, recordCount }) => ({
			id,
			setCount,
			volumeKg,
			recordCount,
		})),
	).toEqual([
		{ id: second, setCount: 2, volumeKg: 700, recordCount: 1 },
		{ id: first, setCount: 2, volumeKg: 600, recordCount: 0 },
	]);
	const totals = await athlete.query(api.activities.list, {
		sport: "strength",
	});
	expect(totals.items.map((item) => item.id)).toEqual([second, first]);
	for (const item of totals.items) {
		expect(item.setCount).toBeUndefined();
		expect(item.recordCount).toBeUndefined();
	}
	await expect(
		athlete.query(api.activities.list, { work: true, limit: 31 }),
	).rejects.toThrow();
});

it("keeps free-session records per exercise on Home, History and the summary", async () => {
	const athlete = convexTest(schema, modules).withIdentity({
		subject: "alice",
	});
	const squat = "shipped:exercise:barbell-back-squat";
	async function free(benchWeights: number[], squatWeights: number[]) {
		const sessionId = await athlete.mutation(api.workoutSessions.create, {});
		for (const [id, weights] of [
			[exerciseId, benchWeights],
			[squat, squatWeights],
		] as const) {
			await athlete.mutation(api.workoutSessions.addExercise, {
				sessionId,
				exerciseId: id,
				planFromLastTime: true,
			});
			for (const [index, weight] of weights.entries())
				await athlete.mutation(api.sets.add, {
					sessionId,
					exerciseId: id,
					operationId: crypto.randomUUID(),
					setNumber: index + 1,
					weight,
					reps: 8,
					unit: "kg",
					setType: "working",
				});
		}
		await athlete.mutation(api.workoutSessions.finish, { id: sessionId });
		return sessionId;
	}
	const first = await free([70], [90]);
	const second = await free([75, 80], [90]);
	const third = await free([80, 70], [85]);
	const fourth = await free([90], [100]);
	for (const args of [{ limit: 4 }, { sport: "strength" }] as const) {
		const { items } = await athlete.query(api.activities.list, {
			...args,
			work: true,
		});
		expect(items.map((row) => [row.id, row.recordCount])).toEqual([
			[fourth, 2],
			[third, 0],
			[second, 1],
			[first, 0],
		]);
	}
	const session = await athlete.query(api.workoutSessions.getById, {
		id: second,
	});
	const sets = await athlete.query(api.sets.listForSession, {
		sessionId: second,
	});
	const references = session?.exercises?.find(
		(e) => e.exerciseId === exerciseId,
	)?.references;
	expect(references?.estimated?.performance).toMatchObject({
		weight: 70,
		reps: 8,
	});
	expect(
		pastRecord(
			sets.filter((s) => s.exerciseId === exerciseId),
			{ equipment: "barbell" },
			references,
		),
	).toMatchObject({ tag: "newEstimated", topLoad: { kg: 80, reps: 8 } });
});

it("marks only sessions with a linked WOD result on enriched pages", async () => {
	const athlete = convexTest(schema, modules).withIdentity({
		subject: "alice",
	});
	const wodId = await athlete.run((ctx) =>
		ctx.db.insert("wods", {
			userId: "alice",
			name: "Fran",
			type: "forTime",
			movements: [],
			isDefault: false,
		}),
	);
	const sessionId = await athlete.mutation(api.workoutSessions.create, {});
	const row = async () =>
		(await athlete.query(api.activities.list, { work: true })).items[0];
	const id = await athlete.mutation(api.wodResults.log, {
		wodId,
		sessionId,
		rxScaled: "rx",
		timeSeconds: 300,
	});
	await athlete.mutation(api.workoutSessions.finish, { id: sessionId });
	expect(await row()).toMatchObject({ sport: "strength", hasWodResult: true });
	expect(
		(await athlete.query(api.activities.list, {})).items[0].hasWodResult,
	).toBeUndefined();
	await athlete.mutation(api.wodResults.remove, { id });
	expect((await row()).hasWodResult).toBe(false);
});
