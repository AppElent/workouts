/// <reference types="vite/client" />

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
