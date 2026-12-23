/// <reference types="vite/client" />
import { SHIPPED_EXERCISES } from "@foundry/core/exercises";
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const values = {
	name: "Paused press",
	muscleGroups: ["chest", "triceps"],
	category: "compound" as const,
	equipment: "barbell" as const,
};

it("updates in place, clears optional fields, and preserves instructions and training references", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const id = await alice.mutation(api.exercises.create, {
		...values,
		notes: "Old",
		weightIncrement: 2.5,
		instructions: ["Pause at the bottom."],
	});
	const setId = await t.run(async (ctx) => {
		const sessionId = await ctx.db.insert("workoutSessions", {
			userId: "alice",
			date: 1,
			startTime: 1,
			status: "completed",
		});
		return ctx.db.insert("sets", {
			userId: "alice",
			sessionId,
			exerciseId: id,
			setNumber: 1,
			reps: 5,
			weight: 80,
			unit: "kg",
			setType: "working",
			loggedAt: 1,
		});
	});
	await alice.mutation(api.exercises.update, {
		id,
		...values,
		name: " Edited press ",
	});
	const exercise = await alice.query(api.exercises.getById, { id });
	expect(exercise).toMatchObject({
		_id: id,
		name: "Edited press",
		isDefault: false,
		userId: "alice",
		instructions: ["Pause at the bottom."],
	});
	expect(exercise?.notes).toBeUndefined();
	expect(exercise?.weightIncrement).toBeUndefined();
	expect(await t.run((ctx) => ctx.db.get(setId))).toMatchObject({
		exerciseId: id,
		weight: 80,
		reps: 5,
	});
});

it("rejects unauthenticated, other-owner and shipped edits", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const id = await alice.mutation(api.exercises.create, values);
	await expect(
		t.mutation(api.exercises.update, { id, ...values }),
	).rejects.toMatchObject({ data: { code: "unauthenticated" } });
	await expect(
		t
			.withIdentity({ subject: "bob" })
			.mutation(api.exercises.update, { id, ...values }),
	).rejects.toMatchObject({ data: { code: "notFound" } });
	await expect(
		alice.mutation(api.exercises.update, {
			id: SHIPPED_EXERCISES[0]._id,
			...values,
		}),
	).rejects.toMatchObject({ data: { code: "readOnly" } });
	expect(await alice.query(api.exercises.getById, { id })).toMatchObject(
		values,
	);
});

it("creates an independent personal copy including instructions and validates edits", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const source = SHIPPED_EXERCISES[0];
	const id = await alice.mutation(api.exercises.create, {
		name: `${source.name} (copy)`,
		muscleGroups: source.muscleGroups,
		category: source.category,
		equipment: source.equipment,
		instructions: source.instructions,
		notes: source.notes,
		weightIncrement: source.weightIncrement,
	});
	expect(id).not.toBe(source._id);
	expect(await alice.query(api.exercises.getById, { id })).toMatchObject({
		isDefault: false,
		userId: "alice",
		muscleGroups: source.muscleGroups,
		instructions: source.instructions,
	});
	expect(
		await alice.query(api.exercises.getHistory, { exerciseId: id }),
	).toEqual([]);
	for (const [input, field, code] of [
		[{ ...values, name: " " }, "name", "required"],
		[{ ...values, weightIncrement: -1 }, "weightIncrement", "invalid"],
	] as const) {
		await expect(
			alice.mutation(api.exercises.update, { id, ...input }),
		).rejects.toMatchObject({ data: { code, field } });
	}
	expect(
		await alice.query(api.exercises.getById, { id: source._id }),
	).toMatchObject({ name: source.name, isDefault: true });
});

it("stores muscle groups lowercased once each and no increment for bodyweight", async () => {
	const alice = convexTest(schema, modules).withIdentity({ subject: "alice" });
	const id = await alice.mutation(api.exercises.create, {
		...values,
		muscleGroups: [" Chest", "chest"],
		equipment: "bodyweight",
		weightIncrement: 2.5,
	});
	const exercise = await alice.query(api.exercises.getById, { id });
	expect(exercise?.muscleGroups).toEqual(["chest"]);
	expect(exercise?.weightIncrement).toBeUndefined();
});

it("stores the measure and keeps it when an older app's edit leaves it out", async () => {
	const alice = convexTest(schema, modules).withIdentity({ subject: "alice" });
	const id = await alice.mutation(api.exercises.create, {
		...values,
		measure: "seconds",
	});
	await alice.mutation(api.exercises.update, {
		id,
		...values,
		name: "Renamed",
	});
	expect(await alice.query(api.exercises.getById, { id })).toMatchObject({
		name: "Renamed",
		measure: "seconds",
	});
	const reps = await alice.mutation(api.exercises.create, values);
	expect(
		(await alice.query(api.exercises.getById, { id: reps }))?.measure,
	).toBeUndefined();
});

it("drops and restores set-derived references when the measure changes", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const id = await alice.mutation(api.exercises.create, values);
	await t.run(async (ctx) => {
		const sessionId = await ctx.db.insert("workoutSessions", {
			userId: "alice",
			date: 1,
			startTime: 1,
			status: "completed",
		});
		await ctx.db.insert("sets", {
			userId: "alice",
			sessionId,
			exerciseId: id,
			setNumber: 1,
			reps: 1,
			weight: 80,
			unit: "kg",
			setType: "working",
			loggedAt: 1,
			performanceVerified: true,
		});
		await ctx.db.insert("oneRepMaxes", {
			userId: "alice",
			exerciseId: id,
			value: 90,
			unit: "kg",
			date: 1,
			source: "manual",
		});
	});
	const state = () =>
		t.run(async (ctx) => ({
			sets: (await ctx.db.query("sets").collect()).map((set) => [
				set.reps,
				set.referenceValueKg ?? null,
			]),
			maxes: (await ctx.db.query("oneRepMaxes").collect())
				.map((max) => max.value)
				.sort(),
		}));
	const measure = (value: "reps" | "seconds") =>
		alice.mutation(api.exercises.update, { id, ...values, measure: value });

	await measure("seconds");
	expect(await state()).toEqual({ sets: [[1, null]], maxes: [90] });
	await measure("reps");
	expect(await state()).toEqual({ sets: [[1, 80]], maxes: [80, 90] });
	await measure("seconds");
	expect(await state()).toEqual({ sets: [[1, null]], maxes: [90] });
});

it("returns history with each set's session name, or null without one", async () => {
	const t = convexTest(schema, modules);
	const alice = t.withIdentity({ subject: "alice" });
	const id = await alice.mutation(api.exercises.create, values);
	const base = {
		userId: "alice",
		exerciseId: id,
		setNumber: 1,
		reps: 5,
		weight: 60,
		unit: "kg" as const,
		setType: "working" as const,
	};
	const full = {
		rpe: 8.5,
		notes: "Paused",
		estimatedMax: 70,
		performanceVerified: true,
		referenceKind: "calculated" as const,
		referenceValueKg: 70,
	};
	const ids = await t.run(async (ctx) => {
		const session = (date: number, name?: string) =>
			ctx.db.insert("workoutSessions", {
				userId: "alice",
				date,
				startTime: date,
				status: "completed",
				name,
			});
		const named = await session(10, "Push");
		const unnamed = await session(20);
		const gone = await session(30);
		const sets = [
			await ctx.db.insert("sets", {
				...base,
				...full,
				sessionId: named,
				loggedAt: 11,
			}),
			await ctx.db.insert("sets", {
				...base,
				sessionId: unnamed,
				loggedAt: 21,
			}),
			await ctx.db.insert("sets", { ...base, sessionId: gone, loggedAt: 31 }),
		];
		await ctx.db.delete(gone);
		return { named, unnamed, gone, sets };
	});
	const row = { ...base, _creationTime: expect.any(Number) };
	expect(
		await alice.query(api.exercises.getHistory, { exerciseId: id }),
	).toEqual([
		{
			...row,
			...full,
			_id: ids.sets[0],
			sessionId: ids.named,
			loggedAt: 11,
			sessionDate: 10,
			sessionName: "Push",
			sessionStatus: "completed",
		},
		{
			...row,
			_id: ids.sets[1],
			sessionId: ids.unnamed,
			loggedAt: 21,
			sessionDate: 20,
			sessionName: null,
			sessionStatus: "completed",
		},
		{
			...row,
			_id: ids.sets[2],
			sessionId: ids.gone,
			loggedAt: 31,
			sessionDate: 31,
			sessionName: null,
		},
	]);
	await expect(
		t.query(api.exercises.getHistory, { exerciseId: id }),
	).rejects.toMatchObject({ data: { code: "unauthenticated" } });
	await expect(t.mutation(api.exercises.remove, { id })).rejects.toMatchObject({
		data: { code: "unauthenticated" },
	});
	expect(await alice.mutation(api.exercises.remove, { id })).toBeNull();
	expect(
		await alice.query(api.exercises.getHistory, { exerciseId: id }),
	).toEqual([]);
});
